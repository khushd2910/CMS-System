// Password hashing. Uses the native "bcrypt" package when it is installed (it hashes on libuv's thread pool,
// so a login never stalls the event loop) and falls back to the pure-JavaScript "bcryptjs" otherwise.
// Both produce and verify the same $2a/$2b hashes, so existing passwords keep working either way.
let native = null;
try {
    native = require("bcrypt");
} catch {
    // Not installed or not built for this platform: bcryptjs is used.
}
const implementation = native || require("bcryptjs");

module.exports = {
    hash: (password, rounds) => implementation.hash(password, rounds),
    compare: (password, hash) => implementation.compare(password, hash),
    hashSync: (password, rounds) => implementation.hashSync(password, rounds),
    compareSync: (password, hash) => implementation.compareSync(password, hash),
    usingNative: Boolean(native),
};
