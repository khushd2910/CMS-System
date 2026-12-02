const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const {
    register,
    login,
    getMe,
    updateCitizenProfile,
    logout,
    forgotPassword,
    resetPassword,
    getCaptcha,
    adminLogin,
    managerLogin,
    verifyEmailCode,
    resendVerification,
    verifyAdminLoginOtp,
    resendAdminLoginOtp,
    requestEmailChange,
    verifyEmailChange,
} = require("../controller/auth.controller");

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/verify-email", verifyEmailCode);
router.post("/resend-verification", resendVerification);
router.get("/captcha", getCaptcha);
router.post("/admin-login", adminLogin);
router.post("/admin-login/verify-otp", verifyAdminLoginOtp);
router.post("/admin-login/resend-otp", resendAdminLoginOtp);
router.post("/manager-login", managerLogin);
router.get("/me", authenticate, getMe);
router.patch("/me", authenticate, requireRole("citizen"), updateCitizenProfile);
router.post("/me/email-change", authenticate, requireRole("citizen"), requestEmailChange);
router.post("/verify-email-change/:token", verifyEmailChange);
router.post("/logout", authenticate, logout);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password/:token", resetPassword);

module.exports = router;
