import Controller from "sap/ui/core/mvc/Controller";
import JSONModel from "sap/ui/model/json/JSONModel";
import ODataModel from "sap/ui/model/odata/v2/ODataModel";
import MessageBox from "sap/m/MessageBox";
import MessageToast from "sap/m/MessageToast";
import Select from "sap/m/Select";
import Button from "sap/m/Button";
import MessageStrip from "sap/m/MessageStrip";
import BusyIndicator from "sap/m/BusyIndicator";
import FileUploader from "sap/ui/unified/FileUploader";

/**
 * @namespace cbo.cboregistery.controller
 */
export default class CBO_Registery extends Controller {

    private sSelectedCBOName: string    = "";
    private sSelectedServiceURL: string = "";
    private sSelectedEntitySet: string  = "";
    private oFieldTypes: Record<string, string> = {};

    // ─────────────────────────────────────────────
    // INIT
    // ─────────────────────────────────────────────
    public onInit(): void {
        this._loadCBORegistry();
    }

    // ─────────────────────────────────────────────
    // STEP 1A — Load CBO Registry dropdown
    // ─────────────────────────────────────────────
    private _loadCBORegistry(): void {
        const oOwner = this.getOwnerComponent();
        if (!oOwner) return;

        const oModel = oOwner.getModel() as ODataModel;
        if (!oModel) {
            MessageBox.error("Default OData model not found.");
            return;
        }

        oModel.read("/YY1_CBOREGISTRY", {
            success: (oData: { results: object[] }) => {
                this.getView()?.setModel(new JSONModel(oData), "registryModel");
                MessageToast.show(`${oData.results.length} CBO(s) loaded`);
                console.log("CBO Registry:", oData.results);
            },
            error: (oError: object) => {
                MessageBox.error("Could not load CBO Registry.");
                console.error(oError);
            }
        });
    }

    // ─────────────────────────────────────────────
    // STEP 1B — Dropdown changed
    // ─────────────────────────────────────────────
    public onCBOChange(oEvent: { getSource: () => Select }): void {
        const oCtx = oEvent.getSource()
            .getSelectedItem()
            ?.getBindingContext("registryModel");

        if (!oCtx) return;

        this.sSelectedCBOName    = oCtx.getProperty("CBOName");
        this.sSelectedServiceURL = oCtx.getProperty("ServiceURL");
        this.sSelectedEntitySet  = oCtx.getProperty("EntitySet");
        this.oFieldTypes         = {};

        (this.byId("cboInfoStrip") as MessageStrip).setText(
            `✔ ${this.sSelectedCBOName} | ` +
            `Service: ${this.sSelectedServiceURL} | ` +
            `Entity: ${this.sSelectedEntitySet}`
        );

        (this.byId("cboInfoStrip")      as MessageStrip).setType("Success");
        (this.byId("btnDownload")       as Button).setEnabled(true);
        (this.byId("fileUploader")      as FileUploader).setEnabled(true);
        (this.byId("btnUpload")         as Button).setEnabled(false);
        (this.byId("uploadResultStrip") as MessageStrip).setVisible(false);

        console.log("Selected:", {
            name:       this.sSelectedCBOName,
            serviceURL: this.sSelectedServiceURL,
            entitySet:  this.sSelectedEntitySet
        });
    }

    // ─────────────────────────────────────────────
    // STEP 2 — Download Schema
    // ─────────────────────────────────────────────
    public onDownloadSchema(): void {
        if (!this.sSelectedServiceURL) {
            MessageToast.show("Please select a CBO first.");
            return;
        }

        const oBusy = this.byId("busyIndicator") as BusyIndicator;
        oBusy.setVisible(true);

        const sServiceURL = this._getServiceURL(this.sSelectedServiceURL);
        console.log("Loading metadata for:", sServiceURL);

        const oTempModel = new ODataModel(sServiceURL, {
            json: true,
            useBatch: false
        });

        oTempModel.attachMetadataLoaded(() => {
            try {
                oBusy.setVisible(false);

                const oMetadata: any = oTempModel.getServiceMetadata();

                if (!oMetadata?.dataServices?.schema) {
                    MessageBox.error("No metadata schema found.");
                    return;
                }

                const aSchemas = oMetadata.dataServices.schema;

                let oTargetSet: any = null;
                let sEntityTypeName = "";

                for (const oSchema of aSchemas) {
                    for (const oContainer of (oSchema.entityContainer || [])) {
                        oTargetSet = (oContainer.entitySet || []).find(
                            (s: any) => s.name === this.sSelectedEntitySet
                        );

                        if (oTargetSet) {
                            const sFull = oTargetSet.entityType || "";
                            sEntityTypeName = sFull.includes(".")
                                ? sFull.split(".").pop()!
                                : sFull;
                            break;
                        }
                    }

                    if (oTargetSet) break;
                }

                if (!oTargetSet) {
                    MessageBox.error(
                        `EntitySet "${this.sSelectedEntitySet}" not found.\n` +
                        `Check EntitySet value in your Registry CBO.`
                    );
                    return;
                }

                let oEntityType: any = null;

                for (const oSchema of aSchemas) {
                    oEntityType = (oSchema.entityType || []).find(
                        (t: any) => t.name === sEntityTypeName
                    );

                    if (oEntityType) break;
                }

                if (!oEntityType) {
                    MessageBox.error(`EntityType "${sEntityTypeName}" not found.`);
                    return;
                }

                const oTypesTemp: Record<string, string> = {};
                const aColumns: string[] = [];

                (oEntityType.property || []).forEach((oProp: any) => {
                    const sName = oProp.name || "";
                    const sType = oProp.type || "";

                    if (!sName || sName.startsWith("SAP_")) return;

                    if (!aColumns.includes(sName)) {
                        aColumns.push(sName);
                        oTypesTemp[sName] = sType;
                    }
                });

                if (aColumns.length === 0) {
                    MessageBox.error("No fields found for this CBO.");
                    return;
                }

                this.oFieldTypes = oTypesTemp;

                console.log("Technical Columns:", aColumns);
                console.log("Field Types:", oTypesTemp);

                // Only column display names are changed here.
                // Technical names remain stored in aColumns and oFieldTypes.
                const aDisplayColumns = aColumns.map((sField) =>
                    this._getCSVDisplayName(sField)
                );

                console.log("CSV Display Columns:", aDisplayColumns);

                const oBlob = new Blob(
                    [aDisplayColumns.join(",") + "\n"],
                    { type: "text/csv;charset=utf-8;" }
                );

                const sURL = URL.createObjectURL(oBlob);
                const oAnchor = document.createElement("a");

                oAnchor.href = sURL;
                oAnchor.download = `${this.sSelectedCBOName}_template.csv`;

                document.body.appendChild(oAnchor);
                oAnchor.click();
                document.body.removeChild(oAnchor);

                URL.revokeObjectURL(sURL);

                (this.byId("fileUploader") as FileUploader).setEnabled(true);

                MessageToast.show(`✔ Template downloaded — ${aDisplayColumns.length} fields`);

            } catch (oError: any) {
                oBusy.setVisible(false);
                MessageBox.error("Metadata parsing failed:\n" + oError.message);
                console.error(oError);
            }
        });

        oTempModel.attachMetadataFailed((oEvent: any) => {
            oBusy.setVisible(false);

            MessageBox.error(
                `Metadata load failed for:\n${sServiceURL}\n\n` +
                `Check:\n` +
                `1. Service is active in SAP\n` +
                `2. Service added to Communication Arrangement\n` +
                `3. Destination "ZBAJAJ_EDI_DEST" URL = https://my430904-api.s4hana.cloud.sap`
            );

            console.error("Metadata failed:", oEvent);
        });
    }

    // ─────────────────────────────────────────────
    // STEP 3A — File selected
    // ─────────────────────────────────────────────
    public onFileChange(oEvent: any): void {
        const sFileName = oEvent.getParameter("newValue");

        if (!sFileName) return;

        const sExt = sFileName.split(".").pop()?.toLowerCase() ?? "";

        if (sExt !== "csv") {
            MessageBox.error("Please select a .csv file.");
            (this.byId("fileUploader") as FileUploader).clear();
            return;
        }

        (this.byId("btnUpload")         as Button).setEnabled(true);
        (this.byId("uploadResultStrip") as MessageStrip).setVisible(false);

        MessageToast.show(`File selected: ${sFileName}`);
    }

    // ─────────────────────────────────────────────
    // STEP 3B — Upload pressed
    // ─────────────────────────────────────────────
    public onUploadData(): void {
        if (!this.sSelectedServiceURL || !this.sSelectedEntitySet) {
            MessageBox.error("No CBO selected.");
            return;
        }

        const oInputEl = (this.byId("fileUploader") as FileUploader)
            .getDomRef()
            ?.querySelector("input[type='file']") as HTMLInputElement;

        const oFile = oInputEl?.files?.[0];

        if (!oFile) {
            MessageBox.warning("Please select a CSV file.");
            return;
        }

        const oReader = new FileReader();

        oReader.onload = (e: ProgressEvent<FileReader>) => {
            const sContent = (e.target?.result as string)
                .replace(/^\uFEFF/, "")
                .trim();

            if (!sContent) {
                MessageBox.error("The file is empty.");
                return;
            }

            this._uploadRecords(sContent);
        };

        oReader.readAsText(oFile);
    }

    // ─────────────────────────────────────────────
    // STEP 3C — Core upload logic
    // ─────────────────────────────────────────────
    private async _uploadRecords(sContent: string): Promise<void> {

        const sServiceURL = this._getServiceURL(this.sSelectedServiceURL);

        const oModel = new ODataModel(sServiceURL, {
            json: true,
            useBatch: false
        });

        const aAllLines = sContent
            .split(/\r?\n/)
            .filter(l => l.trim() !== "");

        if (aAllLines.length < 2) {
            MessageBox.warning("No data rows found.");
            return;
        }

        // Only header names are converted here.
        // CSV friendly names become technical names before payload creation.
        const aHeaders = aAllLines[0]
            .split(",")
            .map(h => this._getTechnicalFieldName(h.trim()));

        const aDataLines = aAllLines
            .slice(1)
            .filter(l => l.replace(/,/g, "").trim() !== "");

        if (!aDataLines.length) {
            MessageBox.warning("No data rows after header.");
            return;
        }

        let iSuccess = 0;
        let iError = 0;
        let iInvalidDate = 0;

        const aDateErrors: string[] = [];
        const aUploadErrors: string[] = [];

        this._setUploadStatus(
            "Uploading records...",
            "Information"
        );

        (this.byId("btnUpload") as Button).setEnabled(false);
        (this.byId("busyIndicator") as BusyIndicator).setVisible(true);

        for (let i = 0; i < aDataLines.length; i++) {

            const aCols = aDataLines[i].split(",");
            const oPayload: Record<string, string> = {};

            let bSkipRow = false;

            aHeaders.forEach((sField, iIdx) => {

                const sRaw = aCols[iIdx]?.trim() ?? "";
                const sType = this.oFieldTypes[sField] ?? "";

                if (
                    (sType === "Edm.DateTime" || sType === "Edm.Date") &&
                    sRaw !== ""
                ) {
                    const sConverted = this._toODataDate(sRaw);

                    if (!sConverted) {
                        bSkipRow = true;

                        aDateErrors.push(
                            `Row ${i + 2}, Field "${this._getCSVDisplayName(sField)}": "${sRaw}" → Expected DD.MM.YYYY`
                        );
                    } else {
                        oPayload[sField] = sConverted;
                    }
                }

                else if (sType === "Edm.Time" && sRaw !== "") {
                    const sConverted = this._toODataTime(sRaw);

                    if (!sConverted) {
                        bSkipRow = true;

                        aDateErrors.push(
                            `Row ${i + 2}, Field "${this._getCSVDisplayName(sField)}": "${sRaw}" → Expected HH:MM or HH:MM:SS`
                        );
                    } else {
                        oPayload[sField] = sConverted;
                    }
                }

                else {
                    oPayload[sField] = sRaw;
                }
            });

            if (bSkipRow) {
                iInvalidDate++;
                continue;
            }

            try {

                if (this.sSelectedCBOName === "YY1_VENDORSUBCONTRACTINGCO") {

                    await this._upsertVendorSubcontractingRecord(
                        oModel,
                        oPayload
                    );

                } else {
                    await this._postRecord(
                        oModel,
                        oPayload
                    );
                }

                iSuccess++;

            } catch (oErr: any) {

                iError++;

                const sErrorMessage =
                    typeof oErr === "string"
                        ? oErr
                        : oErr?.message || "Unknown error";

                let sFieldDetails = "";

                const oPropertyMatch = sErrorMessage.match(/Property '(.+?)'/);

                if (oPropertyMatch && oPropertyMatch[1]) {

                    const sFieldName = oPropertyMatch[1];

                    sFieldDetails =
                        `${this._getCSVDisplayName(sFieldName)}=${oPayload[sFieldName] ?? "N/A"}`;
                }

                else if (
                    sErrorMessage.toLowerCase().includes("already exists") ||
                    sErrorMessage.toLowerCase().includes("duplicate") ||
                    sErrorMessage.toLowerCase().includes("same key")
                ) {

                    sFieldDetails = Object.entries(oPayload)
                        .map(([key, value]) => `${this._getCSVDisplayName(key)}=${value}`)
                        .join(", ");
                }

                aUploadErrors.push(
                    `Row ${i + 2}: ${sErrorMessage}` +
                    (sFieldDetails
                        ? `\nFields: ${sFieldDetails}`
                        : "")
                );
            }
        }

        (this.byId("busyIndicator") as BusyIndicator).setVisible(false);
        (this.byId("btnUpload") as Button).setEnabled(true);

        if (iError === 0 && iInvalidDate === 0) {

            this._setUploadStatus(
                `✔ Upload complete — ${iSuccess} record(s) processed successfully`,
                "Success"
            );

        } else if (iError > 0) {

            this._setUploadStatus(
                `✘ ${iError} record(s) failed during upload`,
                "Error"
            );

        } else if (iInvalidDate > 0) {

            this._setUploadStatus(
                `📅 ${iInvalidDate} row(s) skipped due to invalid date/time`,
                "Warning"
            );
        }

        if (aDateErrors.length > 0) {

            this._setUploadStatus(
                `📅 Invalid Date Errors:\n${aDateErrors.join("\n")}`,
                "Warning"
            );
        }

        if (aUploadErrors.length > 0) {

            this._setUploadStatus(
                `✘ Upload Failed:\n${aUploadErrors.join("\n")}`,
                "Error"
            );
        }

        if (
            iSuccess > 0 &&
            iError === 0 &&
            iInvalidDate === 0
        ) {

            (this.byId("fileUploader") as FileUploader).clear();

            MessageToast.show(
                "All records processed successfully."
            );
        }
    }

    // ─────────────────────────────────────────────
    // _getServiceURL
    // ─────────────────────────────────────────────
    // ROUTE FUNCTIONALITY NOT CHANGED
    private _getServiceURL(sRelativeURL: string): string {

        const sModulePath: string =
            (sap.ui.require as any).toUrl("cbo/cboregistery") ?? "";

        const sAppPrefix =
            sModulePath.replace(/\/resources\/cbo\/cboregistery.*$/, "");

        const sCleanRelative = sRelativeURL.endsWith("/")
            ? sRelativeURL
            : `${sRelativeURL}/`;

        const sFinalURL = `${sAppPrefix}${sCleanRelative}`;

        console.log("App prefix:", sAppPrefix);
        console.log("Resolved service URL:", sFinalURL);

        return sFinalURL;
    }

    // ─────────────────────────────────────────────
    // CSV Header Name Mapping Only
    // ─────────────────────────────────────────────
    private _getCSVDisplayName(sTechnicalName: string): string {

        const mDisplayMap: Record<string, string> = {
            Material: "Material",
            Supplier: "Supplier",
            Plant: "Plant",
            MaxQuantity_V: "Max Quantity",
            MaxQuantity_U: "UoM",
            MaxQuantity_U_Text: "Description"
        };

        return mDisplayMap[sTechnicalName] || sTechnicalName;
    }

    private _getTechnicalFieldName(sCSVHeader: string): string {

        const mTechnicalMap: Record<string, string> = {
            "Material": "Material",
            "Supplier": "Supplier",
            "Plant": "Plant",

            "Max Quantity": "MaxQuantity_V",
            "UoM": "MaxQuantity_U",
            "Description": "MaxQuantity_U_Text",

            // Old technical headers also supported
            "MaxQuantity_V": "MaxQuantity_V",
            "MaxQuantity_U": "MaxQuantity_U",
            "MaxQuantity_U_Text": "MaxQuantity_U_Text"
        };

        return mTechnicalMap[sCSVHeader] || sCSVHeader;
    }

    // ─────────────────────────────────────────────
    // HELPERS
    // ─────────────────────────────────────────────

    /** POST one record to the selected CBO EntitySet */
    private _postRecord(
        oModel: ODataModel,
        oPayload: object
    ): Promise<void> {

        return new Promise((resolve, reject) => {
            oModel.create(`/${this.sSelectedEntitySet}`, oPayload, {
                success: () => resolve(),
                error:   (oErr: any) => reject(this._extractError(oErr))
            });
        });
    }

    /**
     * Upsert logic only for YY1_VENDORSUBCONTRACTINGCO.
     *
     * Check fields:
     * Material + Supplier + Plant
     *
     * If exists:
     * Update only MaxQuantity_V
     *
     * If not exists:
     * Insert full row
     */
    private async _upsertVendorSubcontractingRecord(
        oModel: ODataModel,
        oPayload: Record<string, any>
    ): Promise<void> {

        const sMaterial = String(oPayload.Material ?? "").trim();
        const sSupplier = String(oPayload.Supplier ?? "").trim();
        const sPlant    = String(oPayload.Plant ?? "").trim();

        if (!sMaterial || !sSupplier || !sPlant) {
            throw new Error(
                "Material, Supplier and Plant are mandatory for YY1_VENDORSUBCONTRACTINGCO upsert."
            );
        }

        const aExistingRecords =
            await this._findVendorSubcontractingRecord(
                oModel,
                sMaterial,
                sSupplier,
                sPlant
            );

        if (aExistingRecords.length > 0) {

            const oExisting = aExistingRecords[0];

            if (!oExisting.SAP_UUID) {
                throw new Error(
                    "Existing YY1_VENDORSUBCONTRACTINGCO record found, but SAP_UUID is missing."
                );
            }

            /**
             * Correct key path from your CBO response:
             *
             * YY1_VENDORSUBCONTRACTINGCO(guid'...')
             *
             * Not:
             * YY1_VENDORSUBCONTRACTINGCO(SAP_UUID=guid'...')
             */
            const sPath =
                `/${this.sSelectedEntitySet}(guid'${oExisting.SAP_UUID}')`;

            await this._updateVendorSubcontractingMaxQuantity(
                oModel,
                sPath,
                oPayload.MaxQuantity_V
            );

        } else {

            await this._postRecord(
                oModel,
                oPayload
            );
        }
    }

    /** Find existing YY1_VENDORSUBCONTRACTINGCO row by Material + Supplier + Plant */
    private _findVendorSubcontractingRecord(
        oModel: ODataModel,
        sMaterial: string,
        sSupplier: string,
        sPlant: string
    ): Promise<any[]> {

        const sFilter =
            `Material eq '${this._escapeODataValue(sMaterial)}' and ` +
            `Supplier eq '${this._escapeODataValue(sSupplier)}' and ` +
            `Plant eq '${this._escapeODataValue(sPlant)}'`;

        return new Promise((resolve, reject) => {
            oModel.read(`/${this.sSelectedEntitySet}`, {
                urlParameters: {
                    "$filter": sFilter,
                    "$top": "1"
                },
                success: (oData: any) => {
                    resolve(oData.results || []);
                },
                error: (oErr: any) => {
                    reject(this._extractError(oErr));
                }
            });
        });
    }

    /** Update only MaxQuantity_V for YY1_VENDORSUBCONTRACTINGCO */
    private _updateVendorSubcontractingMaxQuantity(
        oModel: ODataModel,
        sPath: string,
        vMaxQuantity: any
    ): Promise<void> {

        if (
            vMaxQuantity === undefined ||
            vMaxQuantity === null ||
            String(vMaxQuantity).trim() === ""
        ) {
            throw new Error(
                "Max Quantity is mandatory when updating YY1_VENDORSUBCONTRACTINGCO."
            );
        }

        return new Promise((resolve, reject) => {
            oModel.update(
                sPath,
                {
                    MaxQuantity_V: vMaxQuantity
                },
                {
                    success: () => resolve(),
                    error: (oErr: any) => reject(this._extractError(oErr))
                }
            );
        });
    }

    /** Escape single quotes for OData string filter values */
    private _escapeODataValue(sValue: string): string {
        return String(sValue).replace(/'/g, "''");
    }

    /** DD.MM.YYYY → /Date(ms)/ */
    private _toODataDate(sDate: string): string | null {
        if (!sDate) return null;

        const m = sDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

        if (!m) return null;

        const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));

        if (
            d.getUTCDate() !== +m[1] ||
            d.getUTCMonth() !== +m[2] - 1
        ) {
            return null;
        }

        return `/Date(${d.getTime()})/`;
    }

    /** HH:MM or HH:MM:SS → PTxxHxxMxxS */
    private _toODataTime(sTime: string): string | null {
        if (!sTime) return null;

        const m = sTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);

        if (!m) return null;

        const h   = +m[1];
        const min = +m[2];
        const sec = m[3] ? +m[3] : 0;

        if (h > 23 || min > 59 || sec > 59) {
            return null;
        }

        return `PT${h}H${min}M${sec}S`;
    }

    /** Extract readable error message from OData error response */
    private _extractError(oErr: any): string {
        try {
            return JSON.parse(oErr.responseText).error.message.value;
        } catch {
            return oErr.message ?? "Unknown error";
        }
    }

    /** Update the upload result MessageStrip */
    private _setUploadStatus(
        sText: string,
        sType: "Information" | "Success" | "Warning" | "Error"
    ): void {

        const oStrip = this.byId("uploadResultStrip") as MessageStrip;

        if (oStrip) {
            oStrip.setText(sText);
            oStrip.setType(sType);
            oStrip.setVisible(true);
        }
    }
}