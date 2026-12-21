#!/usr/bin/env node
"use strict";

const path = require("path");
const fs = require("fs");
const os = require("os");
const { createGunzip } = require("zlib");
const { pipeline } = require("stream/promises");
const { DateTime } = require("luxon");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });

const SiiLoaderService = require("../services/sii-loader.service");
const loaderService = new SiiLoaderService();

const {
   SII_URLS,
   loginSII,
   getYearMonthPair,
   fetchCredentials,
   ensureDir,
   createBrowser,
   preparePage,
   navigatePages,
   fillComprasVentasForm,
   ensureDownloadHooks,
   sleep,
   isFuturePeriod,
   arg,
   parseTypes,
   monthsOfYear,
} = require("../libs/functions");

const aesKey = process.env.MYSQL_AES_KEY;
const CL_TZ = process.env.SII_TZ || "America/Santiago";
const SALES_DOCUMENTS = {
   33: {
      code: 33,
      displayName: "Factura Electronica (33)",
      nameHint: "FacturaElectronica",
      summaryTexts: ["factura electronica (33)"],
   },
   34: {
      code: 34,
      displayName: "Factura No Afecta o Exenta Electronica (34)",
      nameHint: "FacturaNoAfectaExentaElectronica",
      summaryTexts: [
         "factura no afecta o exenta electronica (34)",
         "factura exenta electronica (34)",
      ],
   },
   48: {
      code: 48,
      displayName: "Comprobante de Pago Electronico (48)",
      nameHint: "ComprobantePagoElectronico",
      summaryTexts: ["comprobante de pago electronico (48)"],
   },
   61: {
      code: 61,
      displayName: "Nota de Credito Electronica (61)",
      nameHint: "NotaCreditoElectronica",
      summaryTexts: ["nota de credito electronica (61)"],
   },
};
const DEFAULT_TYPES = [33, 34, 48, 61];

function normalizeTypesInput(value) {
   if (Array.isArray(value)) {
      const arr = value.map(type => Number(type)).filter(Number.isFinite);
      return arr.length ? arr : null;
   }
   return parseTypes(value || "");
}

function resolveSalesDocuments(types) {
   const seen = new Set();
   return types
      .map(type => Number(type))
      .filter(Number.isFinite)
      .filter((type) => {
         if (seen.has(type)) return false;
         seen.add(type);
         return true;
      })
      .map(type => SALES_DOCUMENTS[type])
      .filter(Boolean);
}

function detailSelectorsForDoc(docTypeCode) {
   return [
      `a[href="#detalle/${docTypeCode}"]`,
      `a[href="#/detalle/${docTypeCode}"]`,
      `a[href*="detalle/${docTypeCode}"]`,
      `a[ui-sref*="detalle"][href*="${docTypeCode}"]`,
   ];
}

async function ensureWritableDir(dirPath) {
   const abs = path.isAbsolute(dirPath) ? dirPath : path.resolve(process.cwd(), dirPath);
   await ensureDir(abs);

   const probe = path.join(abs, `.write-test-${process.pid}-${Date.now()}`);
   fs.writeFileSync(probe, "ok", "utf8");
   fs.unlinkSync(probe);
   return abs;
}

async function resolveDownloadDir(entityId, year) {
   const candidates = [
      process.env.SII_DOWNLOAD_DIR ? path.join(process.env.SII_DOWNLOAD_DIR, String(entityId), String(year)) : null,
      path.join(path.resolve(__dirname, "downloads"), String(entityId), String(year)),
      path.join(os.tmpdir(), "leins-sii-downloads", String(entityId), String(year)),
   ].filter(Boolean);

   let lastError = null;
   for (const candidate of candidates) {
      try {
         return await ensureWritableDir(candidate);
      } catch (err) {
         lastError = err;
         console.warn(`Directorio de descarga no disponible (${candidate}): ${err.message}`);
      }
   }

   throw new Error(`No hay directorio de descarga writable. Ultimo error: ${lastError?.message || "desconocido"}`);
}

function getArgValue(flag) {
   const withEquals = process.argv.find(v => v.startsWith(`--${flag}=`));
   if (withEquals) return withEquals.split("=").slice(1).join("=");

   const idx = process.argv.indexOf(`--${flag}`);
   return (idx !== -1 && process.argv[idx + 1]) ? process.argv[idx + 1] : null;
}

function normalizeText(value) {
   return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
}

async function removeBlockingOverlays(page) {
   await page.evaluate(() => {
      document
         .querySelectorAll("#esperaDialog, .modal-backdrop, .block-ui-wrapper, .block-ui-overlay")
         .forEach(el => el.remove());
   }).catch(() => {});
}

async function saveDebugSnapshot(page, downloadDir, filename) {
   const fallbackDir = path.join(os.tmpdir(), "leins-sii-debug");
   try {
      const html = await page.content();
      const url = page.url();
      const bodyText = await page.evaluate(() => document.body.innerText || "").catch(() => "");
      const filePath = path.join(downloadDir, filename);
      fs.writeFileSync(filePath, `URL: ${url}\n\nTEXT:\n${bodyText}\n\nHTML:\n${html}`, "utf8");
      console.log(`Snapshot diagnostico guardado: ${filePath}`);
   } catch (err) {
      try {
         await ensureWritableDir(fallbackDir);
         const html = await page.content();
         const url = page.url();
         const bodyText = await page.evaluate(() => document.body.innerText || "").catch(() => "");
         const fallbackPath = path.join(fallbackDir, filename);
         fs.writeFileSync(fallbackPath, `URL: ${url}\n\nTEXT:\n${bodyText}\n\nHTML:\n${html}`, "utf8");
         console.warn(`No se pudo guardar snapshot en ${downloadDir}: ${err.message}`);
         console.log(`Snapshot diagnostico guardado en fallback: ${fallbackPath}`);
      } catch (fallbackErr) {
         console.warn(`No se pudo guardar snapshot diagnostico: ${err.message}; fallback: ${fallbackErr.message}`);
      }
   }
}

async function waitForVentasSummary(page, documents = Object.values(SALES_DOCUMENTS), timeout = 45000) {
   const targets = documents.map(doc => ({
      code: doc.code,
      summaryTexts: doc.summaryTexts.map(normalizeText),
   }));

   await page.waitForFunction((docs) => {
      const normalize = (value) => String(value || "")
         .normalize("NFD")
         .replace(/[\u0300-\u036f]/g, "")
         .replace(/\s+/g, " ")
         .trim()
         .toLowerCase();

      const hasDetailLink = docs.some(doc => Boolean(
         document.querySelector(`a[href="#detalle/${doc.code}"], a[href="#/detalle/${doc.code}"], a[href*="detalle/${doc.code}"]`)
      ));
      const text = normalize(document.body.innerText || "");
      const hasDocumentText = docs.some(doc => doc.summaryTexts.some(pattern => text.includes(pattern)));
      const looksLikeVentasSummary = text.includes("venta") && (
         text.includes("tipo documento") || text.includes("resumen") || text.includes("total")
      );
      return hasDetailLink || hasDocumentText || looksLikeVentasSummary;
   }, { timeout }, targets);
}

async function clickFirstVisibleByText(page, selectors, textPatterns, { timeout = 15000 } = {}) {
   const started = Date.now();
   const normalizedPatterns = textPatterns.map(normalizeText);

   while (Date.now() - started < timeout) {
      const handle = await page.evaluateHandle(({ selectors: cssSelectors, patterns }) => {
         const normalize = (value) => String(value || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();

         const nodes = Array.from(document.querySelectorAll(cssSelectors.join(",")));
         return nodes.find((el) => {
            const rect = el.getBoundingClientRect();
            const styles = window.getComputedStyle(el);
            if (!rect.width || !rect.height || styles.display === "none" || styles.visibility === "hidden") {
               return false;
            }
            const text = normalize(el.innerText || el.textContent || el.getAttribute("title") || "");
            return patterns.some(pattern => text.includes(pattern));
         }) || null;
      }, { selectors, patterns: normalizedPatterns });

      const element = handle.asElement();
      if (element) {
         await element.evaluate(el => el.scrollIntoView({ block: "center", inline: "center" }));
         await element.click({ delay: 40 });
         await handle.dispose().catch(() => {});
         return true;
      }

      await handle.dispose().catch(() => {});
      await sleep(500);
   }

   return false;
}

async function clickVentasTab(page, documents = Object.values(SALES_DOCUMENTS)) {
   await removeBlockingOverlays(page);

   const clickedByState = await page.evaluate(() => {
      const candidates = Array.from(document.querySelectorAll("[ui-sref], a, button"));
      const node = candidates.find((el) => {
         const state = el.getAttribute("ui-sref") || "";
         const href = el.getAttribute("href") || "";
         const text = String(el.innerText || el.textContent || "").trim().toLowerCase();
         return state === "venta"
            || state.startsWith("venta(")
            || href === "#venta"
            || href === "#/venta"
            || text === "venta";
      });

      if (!node) return false;
      node.scrollIntoView({ block: "center", inline: "center" });
      node.click();
      return true;
   }).catch(() => false);

   if (clickedByState) {
      await waitForVentasSummary(page, documents, 45000);
      return true;
   }

   const clicked = await clickFirstVisibleByText(
      page,
      ["a", "button"],
      ["venta"],
      { timeout: 12000 }
   );

   if (clicked) {
      await waitForVentasSummary(page, documents, 45000);
   }
   return clicked;
}

async function clickSalesDocumentDetail(page, documentDef) {
   await removeBlockingOverlays(page);

   const targetTexts = documentDef.summaryTexts.map(normalizeText);

   await page.waitForFunction(({ code, texts }) => {
      const normalize = (value) => String(value || "")
         .normalize("NFD")
         .replace(/[\u0300-\u036f]/g, "")
         .replace(/\s+/g, " ")
         .trim()
         .toLowerCase();

      const rows = Array.from(document.querySelectorAll("tr"));
      return rows.some(row => {
         const text = normalize(row.innerText || "");
         return texts.some(pattern => text.includes(pattern)) || (text.includes(`(${code})`) && text.includes("factura"));
      });
   }, { timeout: 30000 }, { code: documentDef.code, texts: targetTexts }).catch(() => {});

   const selectors = detailSelectorsForDoc(documentDef.code);

   for (const selector of selectors) {
      try {
         const link = await page.waitForSelector(selector, { visible: true, timeout: 5000 });
         await Promise.allSettled([
            link.click({ delay: 40 }),
            page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }),
         ]);
         await page.waitForFunction(() => {
            const text = String(document.body.innerText || "").toLowerCase();
            return document.querySelector('button[ng-click*="bajarArchivo"]') || text.includes("exportar csv");
         }, { timeout: 30000 });
         return true;
      } catch (_) {
         // Probar siguiente selector.
      }
   }

   const clickedByText = await page.evaluate((doc) => {
      const normalize = (value) => String(value || "")
         .normalize("NFD")
         .replace(/[\u0300-\u036f]/g, "")
         .replace(/\s+/g, " ")
         .trim()
         .toLowerCase();

      const targetTexts = doc.summaryTexts.map(normalize);
      const links = Array.from(document.querySelectorAll("a"));
      const link = links.find((el) => {
         const text = normalize(el.innerText || el.textContent || "");
         const href = el.getAttribute("href") || "";
         return href.includes(`detalle/${doc.code}`)
            || targetTexts.some(pattern => text.includes(pattern));
      });

      if (!link) return false;
      link.scrollIntoView({ block: "center", inline: "center" });
      link.click();
      return true;
   }, documentDef).catch(() => false);

   if (!clickedByText) return false;

   try {
      await page.waitForFunction(() => {
         const text = String(document.body.innerText || "").toLowerCase();
         return document.querySelector('button[ng-click*="bajarArchivo"]') || text.includes("exportar csv");
      }, { timeout: 30000 });
      return true;
   } catch (_) {
      return false;
   }
}

async function cleanPendingDownloads(downloadDir, nameHint) {
   try {
      const files = fs.readdirSync(downloadDir);
      files.forEach((file) => {
         const shouldRemove = file.endsWith(".crdownload")
            || file.endsWith(".gz")
            || file.startsWith("dte_")
            || (nameHint && file.includes(nameHint) && file.endsWith(".csv"));
         if (shouldRemove) fs.unlinkSync(path.join(downloadDir, file));
      });
   } catch (_) {
      // Ignorar limpieza: el flujo de descarga aun puede continuar.
   }
}

async function waitForNewFile(downloadDir, filesBefore, timeoutMs = 90000) {
   const started = Date.now();
   while (Date.now() - started < timeoutMs) {
      await sleep(1000);
      const filesAfter = fs.readdirSync(downloadDir);
      const newFile = filesAfter.find(file => !filesBefore.includes(file) && !file.endsWith(".crdownload"));
      if (newFile) return path.join(downloadDir, newFile);
   }
   return null;
}

function parseFilenameFromContentDisposition(headerValue) {
   if (!headerValue) return null;
   const match = String(headerValue).match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
   return match && match[1] ? decodeURIComponent(match[1]) : null;
}

function safeDownloadFilename(filename) {
   return path.basename(String(filename || "download.csv"))
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
      .trim() || `download-${Date.now()}.csv`;
}

async function waitAndSaveAttachment(page, downloadDir, { timeoutMs = 90000, nameHint = "FacturaElectronica" } = {}) {
   const response = await page.waitForResponse((res) => {
      const headers = res.headers() || {};
      const cd = headers["content-disposition"] || "";
      const ct = headers["content-type"] || "";
      return /attachment/i.test(cd)
         || /text\/csv|application\/octet-stream|application\/vnd\.ms-excel/i.test(ct);
   }, { timeout: timeoutMs });

   const headers = response.headers() || {};
   const suggested = safeDownloadFilename(
      parseFilenameFromContentDisposition(headers["content-disposition"])
      || `${nameHint}-${Date.now()}.csv`
   );
   const filePath = path.join(downloadDir, suggested);
   const buffer = await response.buffer();
   fs.writeFileSync(filePath, buffer);
   return filePath;
}

async function waitForHookedDownload(page, timeoutMs = 90000) {
   const started = Date.now();
   while (Date.now() - started < timeoutMs) {
      if (page.__lastSavedFile && fs.existsSync(page.__lastSavedFile)) {
         return page.__lastSavedFile;
      }

      const browserPath = await page.evaluate(() => window.__lastSavedFile || null).catch(() => null);
      if (browserPath && fs.existsSync(browserPath)) {
         return browserPath;
      }

      await sleep(500);
   }
   return null;
}

async function gunzipIfNeeded(filePath) {
   if (!filePath || !filePath.endsWith(".gz")) return filePath;

   const csvName = path.basename(filePath).replace(/\.gz$/, "");
   const destPath = path.join(
      path.dirname(filePath),
      csvName.endsWith(".csv") ? csvName : `${csvName}.csv`
   );

   await pipeline(
      fs.createReadStream(filePath),
      createGunzip(),
      fs.createWriteStream(destPath)
   );

   return destPath;
}

async function returnToVentasSummary(page, documents) {
   await removeBlockingOverlays(page);

   const backSelectors = [
      'button[ng-click*="doTheBack"]',
      'button[ng-click*="volver"]',
      'a[ng-click*="doTheBack"]',
      'a[ng-click*="volver"]',
   ];

   for (const selector of backSelectors) {
      try {
         const backButton = await page.waitForSelector(selector, { visible: true, timeout: 3000 });
         await backButton.evaluate(el => el.scrollIntoView({ block: "center", inline: "center" }));
         await backButton.click({ delay: 40 });
         await waitForVentasSummary(page, documents, 30000);
         return true;
      } catch (_) {
         // Probar siguiente forma de volver.
      }
   }

   try {
      await page.goBack({ waitUntil: "networkidle0", timeout: 15000 });
      await waitForVentasSummary(page, documents, 30000);
      return true;
   } catch (_) {
      return false;
   }
}

async function downloadSalesDocument(page, downloadDir, { year, month, documentDef }) {
   const nameHint = `${documentDef.nameHint}_${year}${month}`;

   await cleanPendingDownloads(downloadDir, nameHint);

   const clickedDetail = await clickSalesDocumentDetail(page, documentDef);

   if (!clickedDetail) {
      console.log(`Sin detalle disponible para ${documentDef.displayName} en ${year}-${month}.`);
      return null;
   }

   if (clickedDetail) {
      console.log(`Detalle ${documentDef.displayName} abierto.`);
      const exportSelector = "button[ng-click*='bajarArchivo']";
      try {
         const exportButton = await page.waitForSelector(exportSelector, { visible: true, timeout: 30000 });
         await removeBlockingOverlays(page);

         const filesBefore = fs.readdirSync(downloadDir);
         page.__lastSavedFile = null;
         await page.evaluate(() => { window.__lastSavedFile = null; }).catch(() => {});

         const waitForFilePromise = waitForNewFile(downloadDir, filesBefore, 90000).catch(() => null);
         const waitForHookPromise = waitForHookedDownload(page, 90000).catch(() => null);
         const waitForAttachmentPromise = waitAndSaveAttachment(page, downloadDir, {
            timeoutMs: 90000,
            nameHint,
         }).catch(() => null);

         await exportButton.evaluate(el => el.scrollIntoView({ block: "center", inline: "center" }));
         await exportButton.click({ delay: 40 });

         let downloaded = await Promise.race([
            waitForFilePromise,
            waitForHookPromise,
            waitForAttachmentPromise,
            sleep(90000).then(() => null),
         ]);

         if (!downloaded) {
            const invoked = await page.evaluate(() => {
               const button = document.querySelector('button[ng-click*="bajarArchivo"]');
               if (!button) return false;
               button.click();
               return true;
            }).catch(() => false);

            if (invoked) {
               downloaded = await Promise.race([
                  waitForNewFile(downloadDir, filesBefore, 45000).catch(() => null),
                  waitForHookedDownload(page, 45000).catch(() => null),
                  waitAndSaveAttachment(page, downloadDir, { timeoutMs: 45000, nameHint }).catch(() => null),
                  sleep(45000).then(() => null),
               ]);
            }
         }

         if (downloaded) return gunzipIfNeeded(downloaded);
      } catch (err) {
         console.warn(`No se pudo exportar CSV desde detalle ${documentDef.code}: ${err.message}`);
         try {
            const backButton = await page.waitForSelector('button[ng-click*="doTheBack"]', { visible: true, timeout: 5000 });
            await backButton.click({ delay: 40 });
            await page.waitForSelector(detailSelectorsForDoc(documentDef.code).join(","), { visible: true, timeout: 15000 });
         } catch (_) {
            // Si no vuelve al resumen, el fallback probablemente no estara disponible.
         }
      }
   }

   await saveDebugSnapshot(page, downloadDir, `debug-exportar-csv-${documentDef.code}-${year}${month}.html`);
   throw new Error(`No se pudo descargar el CSV desde el detalle ${documentDef.displayName}`);
}

const run = async ({ entityId = null, year: inYear = null, month: inMonth = null, types = null } = {}) => {
   console.log("Iniciando servicio SII Ventas - Facturas Electronicas");

   const now = DateTime.now().setZone(CL_TZ);
   const cliEntityId = entityId || getArgValue("entityId") || getArgValue("entity");
   const yearInput = inYear || getArgValue("year") || arg("year", now.toFormat("yyyy"));
   const monthInput = inMonth || getArgValue("month") || arg("month", now.toFormat("MM"));
   const fullYear = String(monthInput).toUpperCase() === "ALL" || process.argv.includes("--fullYear");
   const requestedTypes = normalizeTypesInput(types) || parseTypes(getArgValue("types") || arg("types", "")) || DEFAULT_TYPES;
   const salesDocuments = resolveSalesDocuments(requestedTypes);
   const onlyTypes = salesDocuments.map(doc => doc.code);

   const { year, month } = getYearMonthPair(yearInput, fullYear ? "01" : monthInput);

   console.log(`Modo: ${fullYear ? "anual" : "mensual"}`);
   console.log(`Objetivo: ${fullYear ? `anio ${year}` : `${year}-${month}`}`);
   console.log(`Tipos documento: ${onlyTypes.join(", ")}`);

   if (!salesDocuments.length) {
      console.error(`No hay tipos de venta soportados en: ${requestedTypes.join(", ")}`);
      return { ok: false, message: "Sin tipos de venta soportados" };
   }

   if (!fullYear && isFuturePeriod(year, month, CL_TZ)) {
      console.warn(`Periodo futuro ${year}-${month}. Cancelando.`);
      return { ok: false, message: "Periodo futuro" };
   }

   if (!aesKey) {
      console.error("Falta MYSQL_AES_KEY");
      process.exit(2);
   }

   let siiCreds = await fetchCredentials({ type: "SII", aesKey });

   if (cliEntityId) {
      siiCreds = siiCreds.filter(c => String(c.entity_id) === String(cliEntityId));
      if (!siiCreds.length) {
         console.error(`No se encontraron credenciales para entityId ${cliEntityId}`);
         return { ok: false, message: "Sin credenciales" };
      }
   } else {
      const seen = new Set();
      siiCreds = siiCreds.filter(c => {
         const key = `${c.rut_sin_dv}-${c.dv}`;
         if (seen.has(key)) return false;
         seen.add(key);
         return true;
      });
   }

   if (!siiCreds.length) {
      console.log("No hay credenciales SII activas.");
      return { ok: true, count: 0 };
   }

   const browser = await createBrowser();
   const statsReport = { processed: 0, errors: [], details: [] };

   try {
      const processEntity = async (creds) => {
         const label = `${creds.legal_name || "Empresa"} (${creds.rut_sin_dv}-${creds.dv})`;
         const context = await browser.createBrowserContext();
         const page = await context.newPage();

         try {
            console.log(`Procesando: ${label}`);

            const downloadDir = await resolveDownloadDir(creds.entity_id, year);
            console.log(`Directorio de descargas: ${downloadDir}`);

            await preparePage(page, {
               downloadDir,
               navTimeout: 60000,
               defaultTimeout: 60000,
               blockResources: true,
            });
            await ensureDownloadHooks(page, downloadDir);

            let logged = false;
            for (let attempt = 1; attempt <= 3; attempt++) {
               try {
                  await loginSII(page, creds.rut_sin_dv, creds.dv, creds.clave);
                  logged = true;
                  break;
               } catch (_) {
                  await sleep(2000);
               }
            }
            if (!logged) throw new Error("Fallo login tras 3 intentos");

            // El SII a veces carga muy lento y no muestra el formulario a tiempo.
            // Reintentamos hasta 3 veces antes de considerar el fallo definitivo.
            let navigated = false;
            for (let navAttempt = 1; navAttempt <= 3; navAttempt++) {
               try {
                  await navigatePages(page, [SII_URLS.comprasventas], {
                     lastSelector: 'form[name="formContribuyente"]',
                     timeout: 60000,
                  });
                  navigated = true;
                  break;
               } catch (navErr) {
                  // guardar snapshot del último intento para diagnosticar qué muestra el SII
                  if (navAttempt === 3) {
                     console.log(`❌ SII no cargó el formulario tras 3 intentos. Guardando diagnóstico...`);
                     await saveDebugSnapshot(page, downloadDir, `debug-formcontribuyente-timeout-${creds.entity_id}-${Date.now()}.html`);
                     throw navErr;
                  }
                  console.log(`⚠️ SII no respondió al cargar formulario (intento ${navAttempt}/3), reintentando en 15s...`);
                  await sleep(15000);
               }
            }
            if (!navigated) throw new Error("SII no cargó el formulario tras 3 intentos");

            const monthsList = fullYear ? monthsOfYear(year) : [{ year, month }];

            for (const { month: mm } of monthsList) {
               if (isFuturePeriod(year, mm, CL_TZ)) {
                  if (fullYear) console.log(`Deteniendo anual en ${year}-${mm} (periodo futuro).`);
                  break;
               }

               console.log(`Periodo ${year}-${mm}`);

               try {
                  const hasForm = await page.$('form[name="formContribuyente"]');
                  if (!hasForm) {
                     const returned = await returnToVentasSummary(page, salesDocuments).catch(() => false);
                     const hasFormAfterBack = returned ? await page.$('form[name="formContribuyente"]') : null;
                     if (!hasFormAfterBack) {
                        await navigatePages(page, [SII_URLS.comprasventas], {
                           lastSelector: 'form[name="formContribuyente"]',
                           timeout: 60000,
                        });
                     }
                  }

                  await fillComprasVentasForm(page, {
                     rut: `${creds.rut_sin_dv}-${creds.dv}`,
                     mes: mm,
                     anho: String(year),
                     timeout: 60000,
                  });

                  try {
                     const salesTabClicked = await clickVentasTab(page, salesDocuments);
                     if (!salesTabClicked) {
                        await saveDebugSnapshot(page, downloadDir, `debug-sin-pestana-venta-${year}${mm}.html`);
                        throw new Error("No se encontro la pestana Ventas");
                     }
                  } catch (errVenta) {
                     await saveDebugSnapshot(page, downloadDir, `debug-pestana-venta-${year}${mm}.html`);
                     throw new Error(`No se pudo abrir la pestana Ventas: ${errVenta.message}`);
                  }

                  for (let index = 0; index < salesDocuments.length; index++) {
                     const documentDef = salesDocuments[index];
                     const file = await downloadSalesDocument(page, downloadDir, { year, month: mm, documentDef });

                     if (!file) {
                        console.log(`No se descargo archivo ${documentDef.displayName} para ${year}-${mm}.`);
                        continue;
                     }

                     const stats = await loaderService.loadCsv(file, {
                        entityId: creds.entity_id,
                        year,
                        month: mm,
                        onlyTypes,
                        operationType: "INCOME",
                        defaultDocType: documentDef.code,
                     });

                     console.log(`BD ${documentDef.displayName}: ${stats.totals.processed} procesados, ${stats.totals.inserted} nuevos, ${stats.totals.updated} actualizados, ${stats.totals.skipped} omitidos.`);
                     if (stats.totals.skipReasons && Object.keys(stats.totals.skipReasons).length) {
                        console.log(`Omitidos por motivo: ${JSON.stringify(stats.totals.skipReasons)}`);
                     }
                     statsReport.processed += stats.totals.processed;
                     statsReport.details.push({
                        entityId: creds.entity_id,
                        year,
                        month: mm,
                        docType: documentDef.code,
                        totals: stats.totals,
                     });

                     if (index < salesDocuments.length - 1 || fullYear) {
                        const backToSummary = await returnToVentasSummary(page, salesDocuments);
                        if (!backToSummary && index < salesDocuments.length - 1) {
                           await fillComprasVentasForm(page, {
                              rut: `${creds.rut_sin_dv}-${creds.dv}`,
                              mes: mm,
                              anho: String(year),
                              timeout: 60000,
                           });
                           const reopened = await clickVentasTab(page, salesDocuments);
                           if (!reopened) throw new Error("No se pudo volver al resumen de Ventas");
                        }
                     }
                  }
               } catch (errStep) {
                  const pageText = await page.evaluate(() => document.body.innerText).catch(() => "");
                  if (pageText.includes("no existen movimientos")) {
                     console.log("Sin movimientos.");
                  } else {
                     console.error(`Error periodo ${mm}: ${errStep.message}`);
                     statsReport.errors.push(`Entity ${creds.entity_id} ${year}-${mm}: ${errStep.message}`);
                  }
               }

               if (fullYear) await sleep(2000);
            }
         } finally {
            try {
               const { logoutSII } = require('../libs/functions');
               if (page) await logoutSII(page).catch(() => {});
            } catch (e) {}
            await context.close();
         }
      };

      for (const creds of siiCreds) {
         await processEntity(creds);
      }

      return { ok: true, stats: statsReport };
   } finally {
      console.log("Finalizado SII Ventas - Factura Electronica.");
      await browser.close();
   }
};

if (require.main === module) {
   run().catch(err => {
      console.error("FATAL:", err);
      process.exit(1);
   });
}

module.exports = {
   runManualSync: (entityId, year, month, options = {}) => run({
      entityId,
      year,
      month,
      types: options.types || options.onlyTypes || null,
   }),
};
