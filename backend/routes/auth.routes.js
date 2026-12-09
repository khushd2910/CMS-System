const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const {
    captchaLimiter,
    registerLimiter,
    verificationLimiter,
    passwordResetLimiter,
    accountDeleteLimiter,
    adminOtpVerifyLimiter,
    adminOtpResendLimiter,
    staffLoginLimiter,
} = require("../middleware/rate-limit");
const {
    register,
    login,
    getMe,
    updateCitizenProfile,
    logout,
    forgotPassword,
    forgotStaffPassword,
    resetPassword,
    resetStaffPassword,
    getCaptcha,
    adminLogin,
    managerLogin,
    verifyEmailCode,
    resendVerification,
    verifyAdminLoginOtp,
    resendAdminLoginOtp,
    requestEmailChange,
    verifyEmailChange,
    changePassword,
    refreshSession,
} = require("../controller/auth.controller");
const { deleteAccount } = require("../controller/citizen-actions.controller");

const router = express.Router();

router.post("/register", registerLimiter, register);
router.post("/login", login);
router.post("/verify-email", verificationLimiter, verifyEmailCode);
router.post("/resend-verification", verificationLimiter, resendVerification);
router.get("/captcha", captchaLimiter, getCaptcha);
router.post("/admin-login", staffLoginLimiter, adminLogin);
router.post("/admin-login/verify-otp", adminOtpVerifyLimiter, verifyAdminLoginOtp);
router.post("/admin-login/resend-otp", adminOtpResendLimiter, resendAdminLoginOtp);
router.post("/manager-login", staffLoginLimiter, managerLogin);
router.get("/me", authenticate, getMe);
router.patch("/me", authenticate, requireRole("citizen"), updateCitizenProfile);
router.post("/me/email-change", authenticate, requireRole("citizen"), requestEmailChange);
router.delete("/me", authenticate, requireRole("citizen"), accountDeleteLimiter, deleteAccount);
router.post("/me/change-password", authenticate, requireRole("citizen"), changePassword);
router.post("/verify-email-change/:token", verifyEmailChange);
router.post("/refresh", authenticate, requireRole("citizen", "admin", "manager"), refreshSession);
router.post("/logout", authenticate, logout);
router.post("/forgot-password", passwordResetLimiter, forgotPassword);
router.post("/staff/forgot-password", passwordResetLimiter, forgotStaffPassword);
router.post("/reset-password/:token", resetPassword);
router.post("/staff/reset-password/:token", resetStaffPassword);

module.exports = router;
