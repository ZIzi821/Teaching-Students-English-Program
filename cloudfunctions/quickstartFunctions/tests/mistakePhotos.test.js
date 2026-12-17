const assert = require("assert");
const mistakePhotos = require("../mistakePhotos");
const { createMistakePhotoService } = require("../mistakePhotoService");

// ---------- 纯逻辑 ----------
const folder = mistakePhotos.getStudentFolder("student-1");
assert.strictEqual(folder, "mistake-photos/student-1/");
const photoInput = (name) => ({
  fileID: `cloud://env.bucket/${folder}2026-12/${name}.jpg`,
  cloudPath: `${folder}2026-12/${name}.jpg`,
  previewFileID: `cloud://env.bucket/${folder}2026-12/${name}-preview.jpg`,
  previewCloudPath: `${folder}2026-12/${name}-preview.jpg`,
  fileSize: 300000,
});
assert.ok(mistakePhotos.normalizePhoto(photoInput("a"), "student-1"));
assert.strictEqual(mistakePhotos.normalizePhoto(photoInput("a"), "student-2"), null, "another student's folder is rejected");
assert.strictEqual(mistakePhotos.normalizePhoto(Object.assign(photoInput("a"), {
  cloudPath: `${folder}../student-2/a.jpg`,
  fileID: `cloud://env.bucket/${folder}../student-2/a.jpg`,
}), "student-1"), null, "path traversal is rejected");
assert.strictEqual(mistakePhotos.normalizePhoto(Object.assign(photoInput("a"), {
  fileID: "cloud://env.bucket/lesson-materials/x.jpg",
}), "student-1"), null, "fileID must match the cloud path");
assert.strictEqual(mistakePhotos.normalizePhoto(Object.assign(photoInput("a"), { previewFileID: "" }), "student-1"), null);
assert.strictEqual(mistakePhotos.normalizeNote("x".repeat(300)).length, mistakePhotos.MAX_NOTE_LENGTH);

const DAY = mistakePhotos.DAY_MS;
const now = Date.UTC(2026, 11, 17, 4, 0, 0);
assert.strictEqual(mistakePhotos.isExpired({ status: "pending", organizedAtMs: 0 }, now), false, "pending photos never expire");
assert.strictEqual(mistakePhotos.isExpired({ status: "organized", organizedAtMs: now - 29 * DAY }, now), false);
assert.strictEqual(mistakePhotos.isExpired({ status: "organized", organizedAtMs: now - 30 * DAY }, now), true);
assert.strictEqual(mistakePhotos.getDaysUntilDeletion({ status: "organized", organizedAtMs: now - 29.5 * DAY }, now), 1);
assert.strictEqual(mistakePhotos.getDaysUntilDeletion({ status: "organized", organizedAtMs: now }, now), 30);

const entries = mistakePhotos.buildExportEntries([
  { createdAtMs: Date.UTC(2026, 11, 16, 2), cloudPath: "x/b.png", note: "期中卷第 2 页" },
  { createdAtMs: Date.UTC(2026, 11, 15, 2), cloudPath: "x/a.jpg" },
]);
assert.deepStrictEqual(entries.map((entry) => entry.name), ["2026-12-15_01.jpg", "2026-12-16_02.png"]);
assert.ok(mistakePhotos.buildExportReadme("冯嘉文", entries).includes("2026-12-16_02.png  备注：期中卷第 2 页"));

// zip：按格式读回中央目录，核对文件名、大小和 CRC。
const readZip = (buffer) => {
  const endOffset = buffer.length - 22;
  assert.strictEqual(buffer.readUInt32LE(endOffset), 0x06054b50, "end of central directory");
  const count = buffer.readUInt16LE(endOffset + 10);
  let offset = buffer.readUInt32LE(endOffset + 16);
  const files = [];
  for (let index = 0; index < count; index += 1) {
    assert.strictEqual(buffer.readUInt32LE(offset), 0x02014b50);
    const crc = buffer.readUInt32LE(offset + 16);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.slice(offset + 46, offset + 46 + nameLength).toString("utf8");
    assert.strictEqual(buffer.readUInt32LE(localOffset), 0x04034b50);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const data = buffer.slice(localOffset + 30 + localNameLength, localOffset + 30 + localNameLength + size);
    assert.strictEqual(mistakePhotos.crc32(data), crc, `crc of ${name}`);
    files.push({ name, data });
    offset += 46 + nameLength;
  }
  return files;
};
assert.strictEqual(mistakePhotos.crc32(Buffer.from("123456789")), 0xcbf43926, "standard CRC-32 check value");
const zipFiles = readZip(mistakePhotos.buildZip([
  { name: "2026-12-15_01.jpg", data: Buffer.from([1, 2, 3, 4]) },
  { name: "照片说明.txt", data: Buffer.from("说明", "utf8") },
], now));
assert.deepStrictEqual(zipFiles.map((file) => file.name), ["2026-12-15_01.jpg", "照片说明.txt"]);
assert.strictEqual(zipFiles[1].data.toString("utf8"), "说明");

// ---------- 服务：内存数据库 ----------
const createMemoryDb = (initial) => {
  const collections = new Map();
  Object.keys(initial).forEach((name) => {
    collections.set(name, new Map(Object.entries(initial[name]).map(([id, doc]) => [id, Object.assign({ _id: id }, doc)])));
  });
  let autoId = 0;
  const collection = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    const store = collections.get(name);
    return {
      add: async ({ data }) => { autoId += 1; store.set(`auto-${autoId}`, Object.assign({ _id: `auto-${autoId}` }, data)); return { _id: `auto-${autoId}` }; },
      doc: (id) => ({
        get: async () => ({ data: store.has(id) ? Object.assign({}, store.get(id)) : null }),
        set: async ({ data }) => { store.set(id, Object.assign({ _id: id }, data)); },
        update: async ({ data }) => { store.set(id, Object.assign({}, store.get(id), data)); },
        remove: async () => { store.delete(id); },
      }),
      where: (query) => {
        let skip = 0;
        let limit = 100;
        const chain = {
          skip: (value) => { skip = value; return chain; },
          limit: (value) => { limit = value; return chain; },
          get: async () => ({
            data: Array.from(store.values())
              .filter((doc) => Object.keys(query).every((key) => doc[key] === query[key]))
              .slice(skip, skip + limit),
          }),
        };
        return chain;
      },
    };
  };
  return { collections, collection, serverDate: () => "server-date" };
};

const db = createMemoryDb({
  students: {
    "student-1": { name: "冯嘉文", mistakeLearningEnabled: true },
    "student-2": { name: "Molly", mistakeLearningEnabled: true },
  },
  mistakePhotos: {
    old: {
      studentId: "student-1", status: "organized", organizedAtMs: Date.now() - 31 * DAY,
      fileID: "cloud://env.bucket/mistake-photos/student-1/old.jpg", previewFileID: "cloud://env.bucket/mistake-photos/student-1/old-p.jpg",
      cloudPath: "mistake-photos/student-1/old.jpg", createdAtMs: 1,
    },
  },
});
let identity = { role: "student", student: { _id: "student-1" } };
const deletedFiles = [];
const checkedFiles = [];
let imageVerdict = "pass";
const createError = (code, message) => Object.assign(new Error(message), { code });
const service = createMistakePhotoService({
  db,
  cloud: {
    getTempFileURL: async ({ fileList }) => ({
      fileList: fileList.map((item) => {
        const fileID = typeof item === "string" ? item : item.fileID;
        return { status: 0, fileID, tempFileURL: `https://example.test/${encodeURIComponent(fileID)}` };
      }),
    }),
    downloadFile: async ({ fileID }) => ({ fileContent: Buffer.from(`photo:${fileID}`) }),
    uploadFile: async ({ cloudPath }) => ({ fileID: `cloud://env.bucket/${cloudPath}` }),
  },
  checkImageFile: async (fileID) => {
    checkedFiles.push(fileID);
    if (imageVerdict === "risk") throw createError("CONTENT_RISK", "risk");
  },
  createError,
  createOneCollection: async () => {},
  deleteUnsafeFiles: async (fileIDs) => { deletedFiles.push(...fileIDs); },
  ensureMistakeLearningAccess: (who, student) => {
    if (who.role === "student" && !student.mistakeLearningEnabled) throw createError("MISTAKE_LEARNING_DISABLED", "off");
  },
  ensureTeacher: async () => {
    if (identity.role !== "teacher") throw createError("PERMISSION_DENIED", "teacher only");
  },
  getIdentity: async () => identity,
});
const photoStore = () => Array.from(db.collections.get("mistakePhotos").values());

(async () => {
  // 家长上传两张；只检查压缩小图；重复提交不重复保存。
  const first = await service.submitPhotos({ data: { requestId: "r1", note: "期中卷", photos: [photoInput("a"), photoInput("b")] } });
  assert.strictEqual(first.savedCount, 2);
  assert.deepStrictEqual(checkedFiles, [photoInput("a").previewFileID, photoInput("b").previewFileID]);
  const again = await service.submitPhotos({ data: { requestId: "r1", note: "期中卷", photos: [photoInput("a"), photoInput("b")] } });
  assert.strictEqual(again.alreadySubmitted, true);
  assert.strictEqual(photoStore().filter((photo) => photo.requestId === "r1").length, 2);

  // 不能把文件存到别的学生目录；最多 9 张。
  await assert.rejects(service.submitPhotos({ data: { requestId: "r2", photos: [Object.assign(photoInput("c"), {
    cloudPath: "mistake-photos/student-2/c.jpg", fileID: "cloud://env.bucket/mistake-photos/student-2/c.jpg",
  })] } }), /没有上传成功/);
  await assert.rejects(service.submitPhotos({ data: { requestId: "r3", photos: Array.from({ length: 10 }, (_, i) => photoInput(`m${i}`)) } }), /1～9/);

  // 内容检查不通过：删掉本次上传的文件，不写记录。
  imageVerdict = "risk";
  await assert.rejects(service.submitPhotos({ data: { requestId: "r4", photos: [photoInput("bad")] } }), /内容检查/);
  assert.ok(deletedFiles.includes(photoInput("bad").fileID) && deletedFiles.includes(photoInput("bad").previewFileID));
  assert.ok(!photoStore().some((photo) => photo.requestId === "r4"));
  imageVerdict = "pass";

  // 列表：已整理满 30 天的旧照片被顺带删除；学生端没有原图链接。
  const studentList = await service.listPhotos({ data: {} });
  assert.strictEqual(studentList.photos.length, 2);
  assert.ok(!photoStore().some((photo) => photo._id === "old"), "expired photo removed");
  assert.ok(deletedFiles.includes("cloud://env.bucket/mistake-photos/student-1/old.jpg"));
  assert.ok(studentList.photos.every((photo) => photo.previewUrl && !photo.originalUrl));
  assert.strictEqual(studentList.canUpload, true);

  // 老师预览学生端：能看，不能上传或删除。
  identity = { role: "teacher" };
  const preview = await service.listPhotos({ data: { mode: "teacherPreview", previewStudentId: "student-1" } });
  assert.strictEqual(preview.canUpload, false);
  assert.ok(preview.photos.every((photo) => !photo.originalUrl));
  await assert.rejects(service.submitPhotos({ data: { requestId: "r5", photos: [photoInput("p")] } }), /教师预览/);
  await assert.rejects(service.deletePhotos({ data: { mode: "teacherPreview", previewStudentId: "student-1", photoIds: [preview.photos[0]._id] } }), /教师预览/);

  // 老师：有原图链接；标为已整理后学生不能再删；可以撤回。
  const teacherList = await service.listPhotos({ data: { studentId: "student-1" } });
  assert.ok(teacherList.photos.every((photo) => photo.originalUrl));
  const ids = teacherList.photos.map((photo) => photo._id);
  await service.markOrganized({ data: { studentId: "student-1", photoIds: [ids[0]] } });
  const afterMark = await service.listPhotos({ data: { studentId: "student-1" } });
  assert.strictEqual(afterMark.organizedCount, 1);
  assert.strictEqual(afterMark.photos.find((photo) => photo._id === ids[0]).daysUntilDeletion, 30);
  await assert.rejects(service.markOrganized({ data: { studentId: "student-2", photoIds: [] } }), /请先选择照片/);
  // 别的学生的照片编号会被忽略。
  const crossStudent = await service.markOrganized({ data: { studentId: "student-2", photoIds: ids } });
  assert.strictEqual(crossStudent.updatedCount, 0);

  identity = { role: "student", student: { _id: "student-1" } };
  const studentDelete = await service.deletePhotos({ data: { photoIds: ids } });
  assert.strictEqual(studentDelete.deletedCount, 1, "students can only delete photos that are not organized yet");
  await assert.rejects(service.markOrganized({ data: { studentId: "student-1", photoIds: ids } }), /teacher only/);

  // 老师打包下载：zip 里有照片和说明文件，返回下载链接。
  identity = { role: "teacher" };
  const remaining = (await service.listPhotos({ data: { studentId: "student-1" } })).photos.map((photo) => photo._id);
  const exported = await service.exportZip({ data: { studentId: "student-1", photoIds: remaining } });
  assert.strictEqual(exported.photoCount, 1);
  assert.ok(exported.downloadUrl.startsWith("https://example.test/"));
  assert.ok(exported.fileName.includes("冯嘉文"));
  await assert.rejects(service.exportZip({ data: { studentId: "student-1", photoIds: Array.from({ length: 61 }, (_, i) => `x${i}`) } }), /已经删除/);

  console.log("mistake photo tests passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
