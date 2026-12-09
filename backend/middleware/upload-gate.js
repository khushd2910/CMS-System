// Limits how many attachment uploads are PROCESSED AT THE SAME TIME by this server process.
// Multer keeps each uploaded file (up to 10 MB) in memory while it is checked, scanned and sent to Cloudinary, so
// without a limit many simultaneous uploads could use a lot of RAM. With the default of 4 the worst case is about 40 MB.
// Extra uploads wait in a short queue (no file data is read yet, so waiting costs almost nothing); if the queue is
// full too, the server answers 503 with Retry-After instead of falling over.
//   ATTACHMENT_UPLOAD_CONCURRENCY  how many at once (default 4)
//   ATTACHMENT_UPLOAD_QUEUE        how many may wait (default 50)
const readNumber = (name, fallback) => {
    const value = Number.parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(value) && value > 0 ? value : fallback;
};

let active = 0;
const waiting = [];

const uploadConcurrencyGate = (req, res, next) => {
    const maxActive = readNumber("ATTACHMENT_UPLOAD_CONCURRENCY", 4);
    const maxWaiting = readNumber("ATTACHMENT_UPLOAD_QUEUE", 50);

    const start = () => {
        active += 1;
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            active -= 1;
            const nextInLine = waiting.shift();
            if (nextInLine) nextInLine();
        };
        // "close" fires when the response is finished OR the browser disconnected, so the slot is always given back.
        res.once("close", release);
        next();
    };

    if (active < maxActive) return start();
    if (waiting.length >= maxWaiting) {
        res.set("Retry-After", "5");
        return res.status(503).json({ message: "The server is busy processing other uploads. Please try again in a few seconds." });
    }
    const entry = () => start();
    waiting.push(entry);
    // The person gave up while waiting: take them out of the line.
    res.once("close", () => {
        const index = waiting.indexOf(entry);
        if (index >= 0) waiting.splice(index, 1);
    });
    return undefined;
};

module.exports = { uploadConcurrencyGate };
