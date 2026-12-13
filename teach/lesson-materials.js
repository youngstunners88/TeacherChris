import { worksheetDimension } from "./board.js?v=20";

const pdfType = "application/pdf";
const imageType = /^image\/(png|jpeg|webp|gif)$/;
const typesByExtension = { pdf: pdfType, png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  webp: "image/webp", gif: "image/gif" };
const sizeLimit = 25_000_000;
const pdfAssets = new URL("./vendor/pdfjs-6.5.438/", import.meta.url);

function materialStore() {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("teacherchris.lessonMaterials", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("files", { keyPath: "id" });
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
}

async function stored(mode, operation) {
  const database = await materialStore();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("files", mode);
      const request = operation(transaction.objectStore("files"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

function pageCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width));
  canvas.height = Math.max(1, Math.floor(height));
  return canvas;
}

async function imageCanvas(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, worksheetDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = pageCanvas(bitmap.width * scale, bitmap.height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

async function openPdf(file) {
  const pdfjs = await import("./vendor/pdfjs-6.5.438/legacy/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("legacy/build/pdf.worker.min.mjs", pdfAssets).href;
  const loading = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL("cmaps/", pdfAssets).href,
    iccUrl: new URL("iccs/", pdfAssets).href,
    standardFontDataUrl: new URL("standard_fonts/", pdfAssets).href,
    wasmUrl: new URL("wasm/", pdfAssets).href,
    useWasm: false,
    enableXfa: false,
  });
  try { return await loading.promise; }
  catch (error) {
    await loading.destroy().catch(() => {});
    throw error;
  }
}

async function pdfCanvas(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: worksheetDimension / Math.max(size.width, size.height) });
  const canvas = pageCanvas(viewport.width, viewport.height);
  try {
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;
    return canvas;
  } finally {
    page.cleanup();
  }
}

export function mountLessonMaterials(host, worksheetTarget) {
  host.innerHTML = `
    <p>Files stay in this browser. During class, students see the page you show on the shared board.</p>
    <label>Upload PDF or worksheet image
      <input data-worksheet-upload type="file" accept=".pdf,image/png,image/jpeg,image/webp,image/gif" multiple>
    </label>
    <label>Add private PDF references
      <input data-private-upload type="file" accept=".pdf,application/pdf" multiple>
    </label>
    <label>Saved materials <select disabled></select></label>
    <label data-pages hidden>Page <input type="number" min="1" step="1" value="1"> <span data-page-count></span></label>
    <div class="actions">
      <button type="button" data-open-private hidden>Open private PDF</button>
      <button type="button" data-show disabled>Show page on whiteboard</button>
      <button type="button" data-remove disabled>Remove file</button>
    </div>
    <p role="status"></p>`;
  const upload = host.querySelector("[data-worksheet-upload]");
  const privateUpload = host.querySelector("[data-private-upload]");
  const openPrivate = host.querySelector("[data-open-private]");
  const list = host.querySelector("select");
  const page = host.querySelector('input[type="number"]');
  const pages = host.querySelector("[data-pages]");
  const pageCount = host.querySelector("[data-page-count]");
  const show = host.querySelector("[data-show]");
  const remove = host.querySelector("[data-remove]");
  const status = host.querySelector("[role=status]");
  let pdf, selectedMaterial, busy = false;

  async function useLibrary(action) {
    busy = true;
    upload.disabled = privateUpload.disabled = list.disabled = show.disabled = openPrivate.disabled = remove.disabled = page.disabled = true;
    try { await action(); }
    finally {
      busy = false;
      upload.disabled = privateUpload.disabled = page.disabled = openPrivate.disabled = false;
      list.disabled = remove.disabled = !list.value;
      show.disabled = !selectedMaterial || Boolean(selectedMaterial.privateReference);
      openPrivate.hidden = !selectedMaterial?.privateReference;
    }
  }

  async function refresh(selected = list.value) {
    const records = await stored("readonly", store => store.getAll());
    records.sort((a, b) => b.added - a.added);
    list.replaceChildren(...records.map(record => new Option(record.file.name + (record.privateReference ? " · private" : ""), record.id)));
    if (records.some(record => record.id === selected)) list.value = selected;
    if (!records.length) list.add(new Option("No saved materials", ""));
  }

  async function resetDocument() {
    const previous = pdf;
    pdf = undefined;
    page.value = "1";
    pages.hidden = true;
    if (previous) await previous.loadingTask.destroy().catch(() => {});
  }

  async function readSelection() {
    await resetDocument();
    if (!list.value) return;
    const material = await stored("readonly", store => store.get(list.value));
    if (!material) throw Error();
    if (material.type === pdfType && !material.privateReference) {
      pdf = await openPdf(material.file);
      page.max = pdf.numPages;
      pageCount.textContent = `of ${pdf.numPages}`;
      pages.hidden = false;
    }
    return material;
  }

  async function selectMaterial() {
    selectedMaterial = undefined;
    try {
      selectedMaterial = await readSelection();
    } catch {
      status.textContent = "Could not open this file. Check that it is readable and the PDF is unlocked.";
    }
  }

  function importFiles(input, privateReference = false) {
    return useLibrary(async () => {
      const files = [...input.files];
      input.value = "";
      let selected;
      let skipped = 0;
      try {
        for (const file of files) {
          const extension = file.name.split(".").at(-1).toLowerCase();
          const type = file.type || typesByExtension[extension];
          if (!file.size || file.size > sizeLimit || (type !== pdfType && (privateReference || !imageType.test(type)))) {
            skipped += 1;
            continue;
          }
          const id = crypto.randomUUID();
          await stored("readwrite", store => store.put({ id, type, file, privateReference, added: Date.now() }));
          selected ??= id;
        }
        await refresh(selected);
        status.textContent = skipped ? "Some files were skipped. Choose a PDF or worksheet image up to 25 MB." :
          "Materials saved in this browser.";
        await selectMaterial();
      } catch {
        await refresh().catch(() => {});
        await selectMaterial();
        status.textContent = "Could not finish saving materials. Check available browser storage.";
      }
    });
  }
  upload.onchange = () => importFiles(upload);
  privateUpload.onchange = () => importFiles(privateUpload, true);

  openPrivate.onclick = () => {
    if (!selectedMaterial?.privateReference) return;
    const url = URL.createObjectURL(selectedMaterial.file);
    const link = document.createElement("a");
    Object.assign(link, { href: url, target: "_blank", rel: "noopener noreferrer" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  list.onchange = () => useLibrary(async () => {
    status.textContent = "";
    await selectMaterial();
  });

  show.onclick = () => useLibrary(async () => {
    const place = worksheetTarget();
    if (!place) {
      status.textContent = "Wait for the lesson board to open before showing a page.";
      return;
    }
    if (!selectedMaterial || selectedMaterial.privateReference) return;
    const number = pdf ? page.valueAsNumber : 1;
    if (pdf && (!Number.isInteger(number) || number < 1 || number > pdf.numPages)) {
      status.textContent = `Choose a page from 1 to ${pdf.numPages}.`;
      return;
    }
    status.textContent = "Preparing worksheet page…";
    try {
      const canvas = pdf ? await pdfCanvas(pdf, number) : await imageCanvas(selectedMaterial.file);
      status.textContent = place(canvas, { materialId: selectedMaterial.id, page: number, pages: pdf?.numPages ?? 1 })
        ? "Page shown on the whiteboard." :
        "Page could not be placed. Check that the board is still open and has room.";
    } catch {
      status.textContent = "Could not render this page. Try a different page or file.";
    }
  });

  remove.onclick = () => {
    if (!confirm("Remove this material from this browser?")) return;
    return useLibrary(async () => {
      try {
        await stored("readwrite", store => store.delete(list.value));
        await refresh();
        status.textContent = "File removed from this browser.";
        await selectMaterial();
      } catch {
        status.textContent = "Could not remove this file.";
      }
    });
  };

  host.closest("details").addEventListener("toggle", () => {
    if (!host.closest("details").open || upload.disabled || list.options.length) return;
    void useLibrary(async () => {
      try {
        await refresh();
        await selectMaterial();
      } catch {
        status.textContent = "Could not open this browser’s lesson materials.";
      }
    });
  });

  return async (id, number) => {
    if (busy) throw new Error("Wait for the current material to finish loading.");
    const place = worksheetTarget();
    if (!place) throw new Error("The whiteboard is opening. Try again in a moment.");
    return useLibrary(async () => {
      let otherPdf;
      try {
        const current = selectedMaterial?.id === id ? pdf : undefined;
        if (!current) {
          const material = await stored("readonly", store => store.get(id));
          if (!material || material.privateReference) throw new Error("Reopen this PDF from Lesson materials to page through it.");
          otherPdf = await openPdf(material.file);
        }
        const document = current || otherPdf;
        const canvas = await pdfCanvas(document, number);
        if (!place(canvas, { materialId: id, page: number, pages: document.numPages })) {
          throw new Error("Could not show this page. Check that the board is open and has space.");
        }
        if (current) page.value = number;
      } finally {
        if (otherPdf) await otherPdf.loadingTask.destroy().catch(() => {});
      }
    });
  };
}
