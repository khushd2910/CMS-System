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
const num = (value) => Number(value.toFixed(2));
const colour = ([r, g, b]) => `${num(r / 255)} ${num(g / 255)} ${num(b / 255)}`;

class SimplePdf {
    constructor() {
        this.pages = [];
        this.addPage();
    }

    addPage() {
        this.pages.push([]);
        return this;
    }

    get ops() {
        return this.pages[this.pages.length - 1];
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

module.exports = { SimplePdf, PAGE_W, PAGE_H, toLatin1 };
