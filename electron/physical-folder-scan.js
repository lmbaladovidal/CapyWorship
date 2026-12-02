/**
 * Escaneo de carpetas físicas de medios (vinculadas en tiempo real).
 *
 * Contrato: distingue "carpeta vacía" de "carpeta no disponible".
 * - Devuelve un arreglo (posiblemente vacío) cuando la carpeta se pudo leer.
 * - Devuelve `null` cuando no se pudo leer (unidad USB/red desconectada, carpeta renombrada,
 *   permisos, error transitorio). El llamador NO debe interpretarlo como "se borraron los archivos".
 */
const path = require('path');
const fs = require('fs');

const MEDIA_EXT_REGEX = /\.(mp4|webm|mov|avi|mkv|png|jpg|jpeg|gif|webp|svg|bmp)$/i;
const IMAGE_EXT_REGEX = /\.(png|jpg|jpeg|gif|webp|svg|bmp)$/i;

async function scanPhysicalFolder(folderPath) {
  if (!folderPath || typeof folderPath !== 'string') return null;
  let entries;
  try {
    entries = await fs.promises.readdir(folderPath, { withFileTypes: true });
  } catch (err) {
    return null;
  }
  const files = [];
  for (const entry of entries) {
    if (entry.isFile() && MEDIA_EXT_REGEX.test(entry.name)) {
      const fullPath = path.join(folderPath, entry.name);
      const isImg = IMAGE_EXT_REGEX.test(entry.name);
      files.push({
        name: entry.name,
        filePath: fullPath,
        url: `file:///${fullPath.replace(/\\/g, '/')}`,
        type: isImg ? 'image/png' : 'video/mp4'
      });
    }
  }
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return files;
}

module.exports = { scanPhysicalFolder, MEDIA_EXT_REGEX, IMAGE_EXT_REGEX };
