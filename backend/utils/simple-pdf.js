// A tiny PDF writer (no extra packages). It only does what the report needs: A4 pages, text in the built-in
// Helvetica fonts, filled rectangles and lines. Text is limited to Latin-1; other characters become "?".
const PAGE_W = 595;
const PAGE_H = 842;

const toLatin1 = (text) =>
    String(text ?? "")
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, "-")
        .replace(/\u2026/g, "...")
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const escapeText = (text) => toLatin1(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
// Advance widths (1/1000 em) of the built-in Helvetica fonts for ASCII 32..126, from the standard Adobe font metrics.
// Characters outside this range (Latin-1 accents etc.) use the fallback below, a little wider than average on purpose.
const HELVETICA = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const HELVETICA_BOLD = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
const FALLBACK_WIDTH = 600;
const glyphWidth = (char, bold) => {
    const code = char.charCodeAt(0);
    return (bold ? HELVETICA_BOLD : HELVETICA)[code - 32] ?? FALLBACK_WIDTH;
};

/** Width in points of `value` in Helvetica (or Helvetica-Bold) at `size`. Uses the same Latin-1 conversion as text(). */
const textWidth = (value, size = 10, bold = false) => {
    let total = 0;
    for (const char of toLatin1(value)) total += glyphWidth(char, bold);
    return (total * size) / 1000;
};

/**
 * Splits text into lines that fit `maxWidth` points. Line breaks in the text are kept (a blank line stays blank),
 * words are never cut unless one word alone is wider than a line, and then it is split between characters.
 */
const wrapText = (value, maxWidth, size = 10, bold = false) => {
    const lines = [];
    for (const paragraph of String(value ?? "").replace(/\r\n?/g, "\n").split("\n").map(toLatin1)) {
        let current = "";
        for (const word of paragraph.split(/\s+/).filter(Boolean)) {
            const candidate = current ? `${current} ${word}` : word;
            if (textWidth(candidate, size, bold) <= maxWidth) { current = candidate; continue; }
            if (current) lines.push(current);
            current = "";
            let rest = word;
            while (textWidth(rest, size, bold) > maxWidth) {
                let cut = rest.length - 1;
                while (cut > 1 && textWidth(rest.slice(0, cut), size, bold) > maxWidth) cut -= 1;
                lines.push(rest.slice(0, cut));
                rest = rest.slice(cut);
            }
            current = rest;
        }
        lines.push(current);
    }
    return lines;
};
const num = (value) => Number(value.toFixed(2));
const colour = ([r, g, b]) => `${num(r / 255)} ${num(g / 255)} ${num(b / 255)}`;

class SimplePdf {
    constructor() {
        this.pages = [];
        this.current = 0;
        this.addPage();
    }

    // Starts a new page and draws on it from now on.
    addPage() {
        this.pages.push([]);
        this.current = this.pages.length - 1;
        return this;
    }

    // Goes back to draw on an earlier page (for example to add "Page 1 of 3" once the page count is known).
    setPage(index) {
        if (index < 0 || index >= this.pages.length) throw new RangeError("No such page.");
        this.current = index;
        return this;
    }

    get pageCount() {
        return this.pages.length;
    }

    get ops() {
        return this.pages[this.current];
    }

    textWidth(value, size, bold) {
        return textWidth(value, size, bold);
    }

    wrap(value, maxWidth, size, bold) {
        return wrapText(value, maxWidth, size, bold);
    }

    // y counts from the TOP of the page, which is easier to lay out than the PDF's bottom-left origin.
    text(x, y, value, { size = 10, bold = false, color = [30, 30, 30], align = "left" } = {}) {
        const content = toLatin1(value);
        // Average Helvetica glyph is about 0.5em wide: good enough to right-align / centre short labels.
        const width = content.length * size * 0.5;
        const left = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
        this.ops.push(
            `BT /${bold ? "F2" : "F1"} ${size} Tf ${colour(color)} rg ${num(left)} ${num(PAGE_H - y)} Td (${escapeText(content)}) Tj ET`
        );
        return this;
    }

    rect(x, y, w, h, fill) {
        this.ops.push(`${colour(fill)} rg ${num(x)} ${num(PAGE_H - y - h)} ${num(w)} ${num(h)} re f`);
        return this;
    }

    line(x1, y1, x2, y2, { color = [180, 190, 205], width = 0.8 } = {}) {
        this.ops.push(`${colour(color)} RG ${width} w ${num(x1)} ${num(PAGE_H - y1)} m ${num(x2)} ${num(PAGE_H - y2)} l S`);
        return this;
    }

    toBuffer() {
        const objects = [];
        const add = (body) => objects.push(body) && objects.length; // returns the object number
        add("<< /Type /Catalog /Pages 2 0 R >>"); // 1
        add(""); // 2: filled in below
        add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"); // 3
        add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"); // 4
        const pageNumbers = [];
        for (const ops of this.pages) {
            const stream = ops.join("\n");
            const contentNo = add(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
            pageNumbers.push(
                add(
                    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNo} 0 R >>`
                )
            );
        }
        objects[1] = `<< /Type /Pages /Kids [${pageNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageNumbers.length} >>`;

        let out = "%PDF-1.4\n";
        const offsets = [];
        objects.forEach((body, index) => {
            offsets.push(Buffer.byteLength(out, "latin1"));
            out += `${index + 1} 0 obj\n${body}\nendobj\n`;
        });
        const xref = Buffer.byteLength(out, "latin1");
        out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
        offsets.forEach((offset) => {
            out += `${String(offset).padStart(10, "0")} 00000 n \n`;
        });
        out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
        return Buffer.from(out, "latin1");
    }
}

module.exports = { SimplePdf, PAGE_W, PAGE_H, toLatin1, textWidth, wrapText };
