const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const app = JSON.parse(read("miniprogram", "app.json"));
const registered = (app.subpackages || app.subPackages || []).flatMap((subpackage) => (
  (subpackage.pages || []).map((page) => `${subpackage.root}/${page}`)
));
["mistake-photos/pages/upload/index", "mistake-photos/pages/manage/index"].forEach((page) => {
  assert.ok(registered.includes(page), `${page} is not registered`);
});

const cloudIndex = read("cloudfunctions", "quickstartFunctions", "index.js");
const logic = read("cloudfunctions", "quickstartFunctions", "mistakePhotos.js");
const service = read("cloudfunctions", "quickstartFunctions", "mistakePhotoService.js");
const upload = read("miniprogram", "utils", "mistakePhotoUpload.js");
const uploadPage = read("miniprogram", "mistake-photos", "pages", "upload", "index.js");
const uploadWxml = read("miniprogram", "mistake-photos", "pages", "upload", "index.wxml");
const managePage = read("miniprogram", "mistake-photos", "pages", "manage", "index.js");
const manageWxml = read("miniprogram", "mistake-photos", "pages", "manage", "index.wxml");
const homeWxml = read("miniprogram", "pages", "index", "index.wxml");
const studentDetail = read("miniprogram", "pages", "student-detail", "index.js");
const batchImport = read("miniprogram", "pages", "batch-import-mistakes", "index.js");

// 云端操作与安全边界
[
  "submitMistakePhotos",
  "listMistakePhotos",
  "deleteMistakePhotos",
  "markMistakePhotosOrganized",
  "exportMistakePhotosZip",
].forEach((action) => assert.ok(cloudIndex.includes(`case "${action}"`), `cloud action ${action} is missing`));
assert.ok(cloudIndex.includes('"mistakePhotos"'), "mistakePhotos collection is not initialized");
assert.ok(logic.includes('"mistake-photos/"') && logic.includes("ORGANIZED_RETENTION_DAYS = 30"), "photo folder or 30-day retention changed");
assert.ok(logic.includes('cloudPath.includes("..")') && logic.includes("fileID.endsWith"), "photo paths must stay inside the student's folder");
assert.ok(service.includes('identity.role !== "student"'), "teacher preview must not upload photos");
assert.ok(service.includes("checkImageFile(photos[index].previewFileID"), "uploaded photos must pass the image safety check");
assert.ok(service.includes("removeExpiredPhotos"), "organized photos are not cleaned up after 30 days");
assert.ok(service.includes("photo.status !== mistakePhotos.STATUS_ORGANIZED"), "students may only delete photos that are not organized yet");
assert.ok(service.includes("await ensureTeacher();") && service.includes("exportZip"), "zip export must be teacher-only");

// 错题本身仍然只存文字：照片不能写进 mistakes 集合。
assert.ok(!service.includes('collection("mistakes")'), "photo service must not write images into mistakes");

// 页面
assert.ok(upload.includes('sourceType: ["album", "camera"]'), "parents must be able to use the camera and the album");
assert.ok(upload.includes("PREVIEW_MAX_EDGE = 750"), "preview images must fit the WeChat image safety check");
assert.ok(uploadPage.includes("submitMistakePhotos") && uploadPage.includes("this.uploadedByPath"), "retrying must not re-upload finished photos");
assert.ok(uploadWxml.includes("拍照或从相册选") && uploadWxml.includes("等老师整理"), "parent upload page is incomplete");
assert.ok(managePage.includes("exportMistakePhotosZip") && managePage.includes("setClipboardData"), "teacher download link is not copied");
assert.ok(manageWxml.includes("打包下载") && manageWxml.includes("标为已整理") && manageWxml.includes("改回未整理"), "teacher actions are incomplete");
assert.ok(homeWxml.includes("goMistakePhotos") && homeWxml.includes("拍错题上传"), "student home has no photo entry");
assert.ok(studentDetail.includes("/mistake-photos/pages/manage/index"), "student detail has no teacher photo entry");
assert.ok(batchImport.includes('type: "listLessons"') && batchImport.includes("onLessonChange"), "batch import cannot choose a lesson from the student page");

console.log("mistake photo validation passed");
