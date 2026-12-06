const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/";
const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const codePattern = /LS-[A-Z]{2}-[ESWN]-[A-Z]{2}-\d{2}-\d{3}/i;
const labels = {
    title: "題材名稱",
    record_code: "登錄編號|作品編號",
    area: "殿區",
    roof: "屋頂部位|屋面部位",
    direction: "屋面朝向",
    component: "構件",
    inspector: "檢視人員",
    inspection_unit: "檢視單位",
    inspection_date: "檢視日期",
    identity: "文資身分",
    age: "年代屬性",
    crafts: "工藝類型(?:[（(]可複選[）)])?",
    author_signature: "作者\\s*[/／]\\s*落款",
    period_section: "年代資訊",
    period_range: "年代區間",
    artifact_year: "文物紀年",
    composition: "重要附屬物",
    subject_description: "題材內容與典故簡述",
    note: "其他備註"
};
const fieldPattern = new RegExp(Object.entries(labels)
    .map(([key, label]) => `(?<${key}>${label})`).join("|"), "g");

function normalizeText(text) {
    return text.replace(/[\u00a0\u3000]/g, " ");
}

const normalizeCode = value => normalizeText(value).replace(/\s*[-‐‑‒–—－]\s*/g, "-");

export function parseSurveyText(text, filename = "", wordFields = {}) {
    const normalized = normalizeText(text);
    const matches = [...normalized.matchAll(fieldPattern)];
    const fields = {};
    for (let index = 0; index < matches.length; index++) {
        const match = matches[index];
        const key = Object.keys(match.groups).find(name => match.groups[name]);
        const value = normalized.slice(match.index + match[0].length, matches[index + 1]?.index)
            .split(/\n\s*[■◆]\s*[^□\n]+\/|\n\s*檢視與填表日期/)[0]
            .replace(/^\s*[：:]?\s*/, "").trim();
        if (value && !fields[key]) fields[key] = value;
    }
    Object.assign(fields, wordFields);
    const firstLine = value => value?.split(/\n/)[0]?.replace(/^[:：\s]+|[_\s]+$/g, "") || "";
    const code = [fields.record_code || "", normalized, filename]
        .map(value => normalizeCode(value).match(codePattern)?.[0]).find(Boolean);
    const date = firstLine(fields.inspection_date).replace(/(?<=\d)[ \t]+(?=\d)/g, "")
        .match(/^(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})/);
    const subjectSection = normalized.match(/^\s*題材典故\s*【\s*題材分類\s*】[^\n]*\n([\s\S]*?)(?=^\s*■\s*工藝保存狀況)/m)?.[1];
    const subject = subjectSection?.split("\n")
        .filter(line => !/^\s*[□■]|影像保存與工藝再現計畫/.test(line))
        .map(line => line.trim()).join("").replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, "");
    const choices = { CP: "剪黏", CS: "泥塑", JP: "交趾陶" };
    const crafts = Object.entries(choices).filter(([, label]) =>
        new RegExp(`[■☑✓✔]\\s*${label}`).test(fields.crafts || "")).map(([key]) => key);
    return {
        record_code: code?.toUpperCase() || "",
        title: firstLine(fields.title),
        inspector: firstLine(fields.inspector),
        inspection_unit: fields.inspection_unit?.split("\n").map(line => line.trim()).filter(Boolean).join(" ") || "",
        inspection_date: date ? [date[1], date[2].padStart(2, "0"), date[3].padStart(2, "0")].join("-") : "",
        author_signature: firstLine(fields.author_signature),
        period_range: firstLine(fields.period_range),
        artifact_year: firstLine(fields.artifact_year).replace(/\s*[□■]\s*待分析.*$/, ""),
        subject_description: fields.subject_description || subject || "",
        note: firstLine(fields.note),
        crafts
    };
}

async function readWord(file) {
    if (!window.JSZip) throw new Error("Word 讀取元件未載入，請重新整理後再試。");
    const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    const part = zip.file("word/document.xml");
    if (!part) throw new Error("找不到 Word 文件內容。請選取 .docx 檔案。");
    const xml = new DOMParser().parseFromString(await part.async("string"), "application/xml");
    if (xml.getElementsByTagName("parsererror").length) throw new Error("無法讀取 Word 文件內容。");
    const nodes = (parent, tag) => Array.from(parent.getElementsByTagNameNS(WORD_NS, tag));
    const paragraphs = parent => nodes(parent, "p").flatMap(p =>
        nodes(p, "*").map(node => node.localName === "t" ? node.textContent :
            node.localName === "br" ? "\n" : "").join("").split("\n")).filter(Boolean);
    const fields = {};
    for (const row of nodes(xml, "tr")) {
        const cells = Array.from(row.children).filter(node => node.localName === "tc");
        for (let index = 0; index + 1 < cells.length; index++) {
            const label = paragraphs(cells[index]).join("").trim();
            const key = Object.keys(labels).find(name => new RegExp(`^(?:${labels[name]})$`).test(label));
            if (key && !fields[key] && key !== "period_section") fields[key] = paragraphs(cells[index + 1]).join("\n");
            if (label === "題材典故" && !fields.subject_description) {
                fields.subject_description = paragraphs(cells[index + 1])
                    .filter(line => !/^【題材分類】|^【題材內容與典故簡述】\s*$/.test(line)).join("\n");
            }
        }
    }
    const text = paragraphs(xml).join("\n");
    return { text, fields };
}

async function readPdf(file) {
    const pdf = await import(`${PDFJS}pdf.mjs`);
    pdf.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.mjs`;
    const task = pdf.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/cmaps/",
        cMapPacked: true,
        isEvalSupported: false
    });
    try {
        const doc = await task.promise;
        const pages = [];
        for (let number = 1; number <= doc.numPages; number++) {
            const page = await doc.getPage(number);
            const { items } = await page.getTextContent();
            pages.push(items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join(""));
            page.cleanup();
        }
        return { text: pages.join("\n") };
    } finally {
        await task.destroy();
    }
}

export async function readSurveyDocument(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    if (extension !== "docx" && extension !== "pdf") throw new Error("請選擇 PDF 或 Word .docx。");
    const { text, fields } = await (extension === "docx" ? readWord(file) : readPdf(file));
    return { text, draft: parseSurveyText(text, file.name, fields) };
}

export function splitSurveyCode(value) {
    const code = normalizeCode(value).trim().toUpperCase();
    const match = code.match(codePattern);
    if (match?.[0] !== code) throw new Error("請輸入完整的作品編號，例如 LS-MH-S-ER-12-005。");
    const [temple_code, area, direction, roof_position, component_code, serial] = code.split("-");
    if (!"SH FL FR LC RC XL XR BT DT GL GR MH TL TR HH YH RL RR TH GH WH PL".split(" ").includes(area) ||
        !["MR","DR","HR","ER","AR","SR","SD","GD","WD"].includes(roof_position) ||
        Number(component_code) > 20) {
        throw new Error("作品編號的殿區、屋面部位或構件代號不在系統清單中。");
    }
    return { record_code: code, temple_code, area, direction, roof_position, component_code, serial };
}
