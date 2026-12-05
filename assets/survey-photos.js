const NS = {
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  wp: "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  pic: "http://schemas.openxmlformats.org/drawingml/2006/picture",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
};

async function resizePhoto(file, maxWidth, maxHeight) {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    try {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
      if (!blob) throw new Error("Image conversion failed");
      const fit = Math.min(maxWidth / canvas.width, maxHeight / canvas.height);
      return {
        data: await blob.arrayBuffer(),
        width: Math.round(canvas.width * fit * 9525),
        height: Math.round(canvas.height * fit * 9525)
      };
    } finally {
      bitmap.close();
      canvas.width = canvas.height = 0;
    }
  } catch {
    throw new Error(`無法讀取「${file.name}」。請選用可正常開啟的 JPG、PNG 或 WebP 圖片。`);
  }
}

function createDrawing(id, relationship, { width, height }) {
  const namespaces = Object.entries(NS).map(([key, value]) => `xmlns:${key}="${value}"`).join(" ");
  return new DOMParser().parseFromString(`
    <w:r ${namespaces}><w:drawing>
      <wp:inline distT="0" distB="0" distL="0" distR="0">
        <wp:extent cx="${width}" cy="${height}"/>
        <wp:docPr id="${id}" name="調查影像 ${id}"/>
        <a:graphic><a:graphicData uri="${NS.pic}">
          <pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="調查影像 ${id}"/><pic:cNvPicPr/></pic:nvPicPr>
            <pic:blipFill><a:blip r:embed="${relationship}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
            <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>
              <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
            </pic:spPr>
          </pic:pic>
        </a:graphicData></a:graphic>
      </wp:inline>
    </w:drawing></w:r>`, "application/xml").documentElement;
}

export async function embedSurveyPhotos(zip, { representative, close, details }) {
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const documentPath = "word/document.xml";
  const relationshipsPath = "word/_rels/document.xml.rels";
  const typesPath = "[Content_Types].xml";
  let documentXml = zip.file(documentPath).asText();
  const xml = parser.parseFromString(documentXml, "application/xml");
  const relationships = parser.parseFromString(zip.file(relationshipsPath).asText(), "application/xml");
  const types = parser.parseFromString(zip.file(typesPath).asText(), "application/xml");
  let drawingId = Math.max(0, ...Array.from(xml.getElementsByTagNameNS(NS.wp, "docPr"), node => Number(node.getAttribute("id")) || 0));

  async function fillSlot(marker, files, width, height) {
    // Each image marker occupies its own run in the shipped Word template.
    const slot = new RegExp(`<w:r(?:\\s[^>]*)?>\\s*(?:<w:rPr(?:\\s[^>]*)?>(?:(?!<\\/w:rPr>)[\\s\\S])*<\\/w:rPr>\\s*)?<w:t(?:\\s[^>]*)?>\\s*${marker}\\s*<\\/w:t>\\s*<\\/w:r>`);
    if (!slot.test(documentXml)) {
      if (files.length) throw new Error("調查表範本缺少已選照片的欄位。請重新整理網頁後再試。");
      return;
    }
    const drawings = [];
    for (const file of files) {
      const photo = await resizePhoto(file, width, height);
      const id = ++drawingId;
      const relationshipId = `rIdSurveyPhoto${id}`;
      const filename = `survey-photo-${id}.jpg`;
      zip.file(`word/media/${filename}`, photo.data);
      const root = relationships.documentElement;
      const relationship = relationships.createElementNS(root.namespaceURI, "Relationship");
      relationship.setAttribute("Id", relationshipId);
      relationship.setAttribute("Type", `${NS.r}/image`);
      relationship.setAttribute("Target", `media/${filename}`);
      root.append(relationship);
      drawings.push(serializer.serializeToString(createDrawing(id, relationshipId, photo)));
    }
    documentXml = documentXml.replace(slot, () => drawings.join(""));
  }

  await fillSlot("QQBASE_IMAGE_REP", representative ? [representative] : [], 550, 250);
  for (let index = 0; index < 8; index++) {
    await fillSlot(`QQBASE_IMAGE_CLOSE_${index + 1}`, close[index] ? [close[index]] : [], 242, 150);
  }
  await fillSlot("QQBASE_IMAGE_DETAILS", details, 236, 155);

  if (representative || close.length || details.length) {
    const root = types.documentElement;
    const defaults = root.getElementsByTagNameNS(root.namespaceURI, "Default");
    if (!Array.from(defaults).some(node => node.getAttribute("Extension") === "jpg")) {
      const imageType = types.createElementNS(root.namespaceURI, "Default");
      imageType.setAttribute("Extension", "jpg");
      imageType.setAttribute("ContentType", "image/jpeg");
      root.append(imageType);
    }
    zip.file(relationshipsPath, serializer.serializeToString(relationships));
    zip.file(typesPath, serializer.serializeToString(types));
  }
  zip.file(documentPath, documentXml);
}
