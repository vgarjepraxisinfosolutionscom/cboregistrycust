/*global QUnit*/
import Controller from "cbo/cboregistery/controller/CBO_Registery.controller";

QUnit.module("CBO_Registery Controller");

QUnit.test("I should test the CBO_Registery controller", function (assert: Assert) {
	const oAppController = new Controller("CBO_Registery");
	oAppController.onInit();
	assert.ok(oAppController);
});