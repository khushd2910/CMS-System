// Handler-level checks for the citizen profile and password endpoints. No database: User/AuditLog are stubbed.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const models = require("../models");

models.AuditLog.create = async () => ({});
const auditRows = [];
models.AuditLog.create = async (row) => { auditRows.push(row); return row; };

const { updateCitizenProfile, changePassword } = require("../controller/auth.controller");

let stored;
const makeUser = async () => ({
    _id: "507f1f77bcf86cd799439011",
    role: "citizen",
    name: "Citizen One",
    email: "citizen@example.test",
    password: await bcrypt.hash("Old-Pass1!", 4),
    tokenVersion: 0,
    address: {},
    saved: 0,
    async save() { this.saved += 1; stored = this; },
});
const stubFindOne = (user) => {
    models.User.findOne = () => {
        const query = Promise.resolve(user);
        query.select = () => Promise.resolve(user);
        return query;
    };
};
const call = async (handler, body, user) => {
    const result = { status: 200, body: null };
    const res = {
        status(code) { result.status = code; return this; },
        json(payload) { result.body = payload; return this; },
        set() { return this; },
    };
    await handler({ body, user: { _id: user._id, role: "citizen" }, ip: "127.0.0.1", headers: {}, get: () => "" }, res, (error) => { throw error; });
    return result;
};
const goodAddress = { state: "Gujarat", district: "Ahmedabad", cityOrTaluka: "Bavla", line: "10 Main Road", pinCode: "382220" };

(async () => {
    // --- profile: address must be a real Gujarat location
    let user = await makeUser(); stubFindOne(user);
    let r = await call(updateCitizenProfile, { address: { ...goodAddress, state: "Maharashtra" } }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /Gujarat only/);
    r = await call(updateCitizenProfile, { address: { ...goodAddress, district: "Ahmedabaad" } }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /District is not valid/);
    r = await call(updateCitizenProfile, { address: { ...goodAddress, cityOrTaluka: "Sanandd" } }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /taluka/i);
    assert.equal(user.saved, 0, "nothing is saved when validation fails");

    // --- profile: date of birth and gender can be edited and cleared
    r = await call(updateCitizenProfile, { dateOfBirth: "2999-01-01" }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /Date of birth/);
    r = await call(updateCitizenProfile, { dateOfBirth: "2015-06-01" }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /18 years old/);
    r = await call(updateCitizenProfile, { gender: "robot" }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /Gender/);
    r = await call(updateCitizenProfile, { dateOfBirth: "1999-04-05", gender: "female", address: goodAddress }, user);
    assert.equal(r.status, 200);
    assert.equal(r.body.user.dateOfBirth, "1999-04-05");
    assert.equal(r.body.user.gender, "female");
    assert.equal(r.body.user.address.district, "Ahmedabad");
    r = await call(updateCitizenProfile, { dateOfBirth: "", gender: "" }, user);
    assert.equal(r.status, 200);
    assert.equal(r.body.user.dateOfBirth, ""); assert.equal(r.body.user.gender, "");

    // --- change password
    user = await makeUser(); stubFindOne(user);
    r = await call(changePassword, { newPassword: "New-Pass2!" }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /current password/i);
    r = await call(changePassword, { currentPassword: "wrong", newPassword: "New-Pass2!" }, user);
    assert.equal(r.status, 400); assert.equal(r.body.code, "INVALID_PASSWORD");
    r = await call(changePassword, { currentPassword: "Old-Pass1!", newPassword: "short" }, user);
    assert.equal(r.status, 400);
    r = await call(changePassword, { currentPassword: "Old-Pass1!", newPassword: "Old-Pass1!" }, user);
    assert.equal(r.status, 400); assert.match(r.body.message, /different/);
    assert.equal(user.saved, 0);

    r = await call(changePassword, { currentPassword: "Old-Pass1!", newPassword: "New-Pass2!" }, user);
    assert.equal(r.status, 200);
    assert.ok(r.body.token, "a fresh token keeps this session signed in");
    assert.equal(user.tokenVersion, 1, "other sessions are signed out");
    assert.ok(await bcrypt.compare("New-Pass2!", stored.password));
    assert.ok(!("password" in (r.body.user || {})), "the hash is never returned");
    assert.equal(auditRows.at(-1)?.event, "citizen_password_changed");

    console.log("profile and password endpoints: 20 checks passed");
})().catch((error) => { console.error(error); process.exit(1); });
