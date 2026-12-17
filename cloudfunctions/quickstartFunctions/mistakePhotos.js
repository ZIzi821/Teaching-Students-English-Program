const crypto = require("crypto");

// 错题照片：家长拍照或从相册上传，老师打包下载后自行整理成文字错题。
// 照片只保存在这里，错题本身仍然只存完整文字（questionText）。
const PHOTO_PATH_PREFIX = "mistake-photos/";
const EXPORT_PATH_PREFIX = "mistake-photo-exports/";
const MAX_PHOTOS_PER_SUBMIT = 9;
const MAX_NOTE_LENGTH = 100;
const ORGANIZED_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EXPORT_PHOTOS = 60;
const MAX_EXPORT_BYTES = 80 * 1024 * 1024;
const EXPORT_LINK_SECONDS = 2 * 60 * 60;
const EXPORT_KEEP_MS = DAY_MS;
const STATUS_PENDING = "pending";
const STATUS_ORGANIZED = "organized";

const asText = (value, limit) => String(value === undefined || value === null ? "" : value).trim().slice(0, limit);

// 云存储目录里使用的学生标识：只保留字母、数字、下划线和短横线。
const safeSegment = (value, fallback = "student") => {
  const text = String(value || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return text || fallback;
};

const getStudentFolder = (studentId) => `${PHOTO_PATH_PREFIX}${safeSegment(studentId)}/`;

const isOwnedPath = (fileID, cloudPath, folder) => Boolean(
  fileID
  && cloudPath
  && cloudPath.startsWith(folder)
  && !cloudPath.includes("..")
  && fileID.startsWith("cloud://")
  && fileID.endsWith(`/${cloudPath}`)
);

// 只接受上传到该学生目录下的照片；原图和压缩小图都必须在同一目录。
const normalizePhoto = (item, studentId) => {
  const source = item || {};
  const folder = getStudentFolder(studentId);
  const fileID = asText(source.fileID, 500);
  const cloudPath = asText(source.cloudPath, 300);
  const previewFileID = asText(source.previewFileID, 500);
  const previewCloudPath = asText(source.previewCloudPath, 300);
  if (!isOwnedPath(fileID, cloudPath, folder)) return null;
  if (!isOwnedPath(previewFileID, previewCloudPath, folder)) return null;
  return {
    fileID,
    cloudPath,
    previewFileID,
    previewCloudPath,
    fileSize: Math.max(0, Math.min(50 * 1024 * 1024, Number(source.fileSize) || 0)),
  };
};

const normalizeNote = (value) => asText(value, MAX_NOTE_LENGTH);

const getPhotoDocumentId = (studentId, requestId, index) => `mistake_photo_${crypto
  .createHash("sha1")
  .update(`${studentId}\n${requestId}\n${index}`)
  .digest("hex")}`;

const isExpired = (photo, nowMs) => Boolean(
  photo
  && photo.status === STATUS_ORGANIZED
  && Number(photo.organizedAtMs) > 0
  && nowMs - Number(photo.organizedAtMs) >= ORGANIZED_RETENTION_DAYS * DAY_MS
);

// 已整理的照片还剩几天删除（向上取整，至少 1 天）；未整理返回 0。
const getDaysUntilDeletion = (photo, nowMs) => {
  if (!photo || photo.status !== STATUS_ORGANIZED || !(Number(photo.organizedAtMs) > 0)) return 0;
  const remaining = Number(photo.organizedAtMs) + ORGANIZED_RETENTION_DAYS * DAY_MS - nowMs;
  return Math.max(1, Math.ceil(remaining / DAY_MS));
};

const formatHongKongDate = (ms) => {
  const date = new Date(Number(ms) + 8 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

const getExtension = (cloudPath) => {
  const matched = String(cloudPath || "").toLowerCase().match(/\.(jpe?g|png|webp|heic)$/);
  return matched ? matched[1].replace("jpeg", "jpg") : "jpg";
};

// 压缩包里的文件名：上传日期_序号.jpg，按上传时间从早到晚编号。
const buildExportEntries = (photos) => (photos || [])
  .slice()
  .sort((left, right) => Number(left.createdAtMs || 0) - Number(right.createdAtMs || 0))
  .map((photo, index) => ({
    photo,
    name: `${formatHongKongDate(photo.createdAtMs)}_${String(index + 1).padStart(2, "0")}.${getExtension(photo.cloudPath)}`,
  }));

const buildExportReadme = (studentName, entries) => {
  const lines = [
    `${studentName || "学生"} 错题照片`,
    `共 ${entries.length} 张，文件名为“上传日期_序号”。`,
    "",
  ];
  entries.forEach((entry) => {
    const note = asText(entry.photo.note, MAX_NOTE_LENGTH);
    lines.push(note ? `${entry.name}  备注：${note}` : entry.name);
  });
  return `${lines.join("\r\n")}\r\n`;
};

// ---------- 不压缩（store）的 zip 打包：照片本身已压缩，打包只为一次下载 ----------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (buffer) => {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const toDosDateTime = (ms) => {
  const date = new Date(Number(ms) + 8 * 60 * 60 * 1000);
  const year = Math.max(1980, date.getUTCFullYear());
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
};

const buildZip = (entries, nowMs = Date.now()) => {
  const { time, date } = toDosDateTime(nowMs);
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  (entries || []).forEach((entry) => {
    const nameBuffer = Buffer.from(String(entry.name), "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || "");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // 文件名使用 UTF-8
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuffer, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + data.length;
  });
  const centralBuffer = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat(localParts.concat([centralBuffer, end]));
};

module.exports = {
  DAY_MS,
  EXPORT_KEEP_MS,
  EXPORT_LINK_SECONDS,
  EXPORT_PATH_PREFIX,
  MAX_EXPORT_BYTES,
  MAX_EXPORT_PHOTOS,
  MAX_NOTE_LENGTH,
  MAX_PHOTOS_PER_SUBMIT,
  ORGANIZED_RETENTION_DAYS,
  PHOTO_PATH_PREFIX,
  STATUS_ORGANIZED,
  STATUS_PENDING,
  buildExportEntries,
  buildExportReadme,
  buildZip,
  crc32,
  formatHongKongDate,
  getDaysUntilDeletion,
  getPhotoDocumentId,
  getStudentFolder,
  isExpired,
  normalizeNote,
  normalizePhoto,
  safeSegment,
};
