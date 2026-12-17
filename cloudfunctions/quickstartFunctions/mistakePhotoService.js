const mistakePhotos = require("./mistakePhotos");

const COLLECTION = "mistakePhotos";
const EXPORT_COLLECTION = "mistakePhotoExports";

const createMistakePhotoService = ({
  db,
  cloud,
  checkImageFile,
  createError,
  createOneCollection,
  deleteUnsafeFiles,
  ensureMistakeLearningAccess,
  ensureTeacher,
  getIdentity,
}) => {
  const loadAllByStudent = async (collectionName, studentId) => {
    const documents = [];
    const pageSize = 100;
    for (let skip = 0; ; skip += pageSize) {
      const result = await db.collection(collectionName).where({ studentId }).skip(skip).limit(pageSize).get();
      const items = result.data || [];
      documents.push(...items);
      if (items.length < pageSize) break;
    }
    return documents;
  };

  const loadStudent = async (studentId) => {
    const result = await db.collection("students").doc(studentId).get();
    if (!result.data) throw createError("INVALID_STUDENT", "学生不存在或已删除");
    return result.data;
  };

  // 学生本人、老师、老师预览学生端三种身份；返回能看的学生和是否可写。
  const resolveViewer = async (data = {}) => {
    const identity = await getIdentity();
    if (identity.role === "student" && identity.student) {
      const student = await loadStudent(identity.student._id);
      ensureMistakeLearningAccess(identity, student, data);
      return { identity, student, role: "student", isTeacherPreview: false };
    }
    if (identity.role === "teacher") {
      const studentId = String(data.studentId || data.previewStudentId || "").trim();
      if (!studentId) throw createError("INVALID_STUDENT", "学生信息不完整，请返回后重试");
      const student = await loadStudent(studentId);
      const isTeacherPreview = data.mode === "teacherPreview";
      ensureMistakeLearningAccess(identity, student, data);
      return { identity, student, role: "teacher", isTeacherPreview };
    }
    throw createError("PERMISSION_DENIED", "请先绑定学习账号");
  };

  const attachUrls = async (photos, includeOriginal) => {
    const fileIDs = Array.from(new Set(photos.reduce((result, photo) => (
      result.concat(photo.previewFileID || [], includeOriginal ? photo.fileID || [] : [])
    ), []).filter(Boolean)));
    const urlByFileID = new Map();
    for (let offset = 0; offset < fileIDs.length; offset += 50) {
      try {
        const result = await cloud.getTempFileURL({ fileList: fileIDs.slice(offset, offset + 50) });
        (result.fileList || []).forEach((file) => {
          if (file && file.status === 0 && file.fileID && file.tempFileURL) {
            urlByFileID.set(String(file.fileID), String(file.tempFileURL));
          }
        });
      } catch (err) {
        console.error("get mistake photo urls failed", err);
      }
    }
    return photos.map((photo) => ({
      previewUrl: urlByFileID.get(String(photo.previewFileID || "")) || "",
      originalUrl: includeOriginal ? urlByFileID.get(String(photo.fileID || "")) || "" : "",
    }));
  };

  const removePhotos = async (photos) => {
    if (!photos.length) return;
    for (let index = 0; index < photos.length; index += 20) {
      await Promise.all(photos.slice(index, index + 20).map((photo) => (
        db.collection(COLLECTION).doc(photo._id).remove().catch((err) => {
          console.error("remove mistake photo record failed", photo._id, err);
        })
      )));
    }
    await deleteUnsafeFiles(photos.reduce((result, photo) => (
      result.concat(photo.fileID || [], photo.previewFileID || [])
    ), []));
  };

  // 已整理满 30 天的照片在列表读取时顺带删除（照片文件和记录一起删）。
  const removeExpiredPhotos = async (photos, nowMs) => {
    const expired = photos.filter((photo) => mistakePhotos.isExpired(photo, nowMs));
    await removePhotos(expired);
    return photos.filter((photo) => !mistakePhotos.isExpired(photo, nowMs));
  };

  const submitPhotos = async (event) => {
    const data = event.data || {};
    const identity = await getIdentity();
    if (identity.role !== "student" || !identity.student) {
      throw createError("PERMISSION_DENIED", "当前为教师预览，请使用学生账号上传错题照片");
    }
    const student = await loadStudent(identity.student._id);
    ensureMistakeLearningAccess(identity, student, data);
    const requestId = String(data.requestId || "").trim().slice(0, 100);
    if (!requestId) throw createError("INVALID_MISTAKE_PHOTO", "上传信息不完整，请重新选择照片");
    const rawPhotos = Array.isArray(data.photos) ? data.photos : [];
    if (!rawPhotos.length || rawPhotos.length > mistakePhotos.MAX_PHOTOS_PER_SUBMIT) {
      throw createError("INVALID_MISTAKE_PHOTO", `每次可上传 1～${mistakePhotos.MAX_PHOTOS_PER_SUBMIT} 张照片`);
    }
    const photos = rawPhotos.map((item) => mistakePhotos.normalizePhoto(item, student._id));
    if (photos.some((photo) => !photo)) {
      throw createError("INVALID_MISTAKE_PHOTO", "有照片没有上传成功，请重新选择");
    }
    await createOneCollection(COLLECTION);
    const documentIds = photos.map((_, index) => mistakePhotos.getPhotoDocumentId(student._id, requestId, index));
    const existing = await Promise.all(documentIds.map((id) => (
      db.collection(COLLECTION).doc(id).get().then((res) => res.data).catch(() => null)
    )));
    if (existing.every(Boolean)) {
      return { success: true, alreadySubmitted: true, savedCount: existing.length };
    }
    // 先用压缩小图做图片安全检查；不通过时删除本次上传的全部文件。
    const allFileIDs = photos.reduce((result, photo) => result.concat(photo.fileID, photo.previewFileID), []);
    try {
      for (let index = 0; index < photos.length; index += 1) {
        if (existing[index]) continue;
        await checkImageFile(photos[index].previewFileID, {
          allowReview: true,
          contextLabel: "mistake-photo",
        });
      }
    } catch (err) {
      // 检查服务暂时不可用时保留文件，家长重试即可；确认有风险才删除本次文件。
      if (err && err.code === "CONTENT_RISK") {
        await deleteUnsafeFiles(allFileIDs.filter((fileID) => !existing.some((doc) => doc && (
          doc.fileID === fileID || doc.previewFileID === fileID
        ))));
        throw createError("CONTENT_RISK", "有照片没有通过内容检查，请换一张清楚的题目照片");
      }
      throw err;
    }
    const nowMs = Date.now();
    const note = mistakePhotos.normalizeNote(data.note);
    for (let index = 0; index < photos.length; index += 1) {
      if (existing[index]) continue;
      await db.collection(COLLECTION).doc(documentIds[index]).set({
        data: Object.assign({}, photos[index], {
          studentId: student._id,
          note,
          requestId,
          batchIndex: index,
          status: mistakePhotos.STATUS_PENDING,
          organizedAtMs: 0,
          createdAt: db.serverDate(),
          createdAtMs: nowMs + index,
        }),
      });
    }
    return { success: true, savedCount: photos.length };
  };

  const listPhotos = async (event) => {
    const data = event.data || {};
    const viewer = await resolveViewer(data);
    await createOneCollection(COLLECTION);
    const nowMs = Date.now();
    const photos = (await removeExpiredPhotos(await loadAllByStudent(COLLECTION, viewer.student._id), nowMs))
      .sort((left, right) => Number(right.createdAtMs || 0) - Number(left.createdAtMs || 0));
    const isTeacherView = viewer.role === "teacher" && !viewer.isTeacherPreview;
    const urls = await attachUrls(photos, isTeacherView);
    return {
      success: true,
      role: viewer.role,
      isTeacherPreview: viewer.isTeacherPreview,
      canUpload: viewer.role === "student",
      student: { _id: viewer.student._id, name: viewer.student.name || "学生" },
      retentionDays: mistakePhotos.ORGANIZED_RETENTION_DAYS,
      pendingCount: photos.filter((photo) => photo.status !== mistakePhotos.STATUS_ORGANIZED).length,
      organizedCount: photos.filter((photo) => photo.status === mistakePhotos.STATUS_ORGANIZED).length,
      photos: photos.map((photo, index) => ({
        _id: photo._id,
        note: photo.note || "",
        status: photo.status === mistakePhotos.STATUS_ORGANIZED ? mistakePhotos.STATUS_ORGANIZED : mistakePhotos.STATUS_PENDING,
        createdAtMs: Number(photo.createdAtMs) || 0,
        uploadedDate: mistakePhotos.formatHongKongDate(photo.createdAtMs),
        daysUntilDeletion: mistakePhotos.getDaysUntilDeletion(photo, nowMs),
        fileSize: Number(photo.fileSize) || 0,
        previewUrl: urls[index].previewUrl,
        originalUrl: urls[index].originalUrl,
      })),
    };
  };

  const loadOwnedPhotos = async (studentId, ids) => {
    const safeIds = Array.from(new Set((Array.isArray(ids) ? ids : []).map((id) => String(id || "").trim()).filter(Boolean)));
    if (!safeIds.length) throw createError("INVALID_MISTAKE_PHOTO", "请先选择照片");
    const photos = await Promise.all(safeIds.map((id) => (
      db.collection(COLLECTION).doc(id).get().then((res) => res.data).catch(() => null)
    )));
    return photos.filter((photo) => photo && photo.studentId === studentId);
  };

  const deletePhotos = async (event) => {
    const data = event.data || {};
    const viewer = await resolveViewer(data);
    if (viewer.isTeacherPreview) throw createError("PERMISSION_DENIED", "教师预览中照片保持原样，请从老师页面管理");
    await createOneCollection(COLLECTION);
    const photos = await loadOwnedPhotos(viewer.student._id, data.photoIds);
    // 学生只能删老师还没整理的照片。
    const deletable = viewer.role === "student"
      ? photos.filter((photo) => photo.status !== mistakePhotos.STATUS_ORGANIZED)
      : photos;
    await removePhotos(deletable);
    return { success: true, deletedCount: deletable.length };
  };

  const markOrganized = async (event) => {
    await ensureTeacher();
    const data = event.data || {};
    const studentId = String(data.studentId || "").trim();
    if (!studentId) throw createError("INVALID_STUDENT", "学生信息不完整，请返回后重试");
    await createOneCollection(COLLECTION);
    const photos = await loadOwnedPhotos(studentId, data.photoIds);
    const organized = data.organized !== false;
    const nowMs = Date.now();
    for (let index = 0; index < photos.length; index += 20) {
      await Promise.all(photos.slice(index, index + 20).map((photo) => (
        db.collection(COLLECTION).doc(photo._id).update({
          data: {
            status: organized ? mistakePhotos.STATUS_ORGANIZED : mistakePhotos.STATUS_PENDING,
            organizedAtMs: organized ? (Number(photo.organizedAtMs) || nowMs) : 0,
            updatedAt: db.serverDate(),
          },
        })
      )));
    }
    return { success: true, updatedCount: photos.length, organized };
  };

  const removeOldExports = async (studentId, nowMs) => {
    await createOneCollection(EXPORT_COLLECTION);
    const exportsList = await loadAllByStudent(EXPORT_COLLECTION, studentId);
    const old = exportsList.filter((item) => nowMs - Number(item.createdAtMs || 0) >= mistakePhotos.EXPORT_KEEP_MS);
    await Promise.all(old.map((item) => db.collection(EXPORT_COLLECTION).doc(item._id).remove().catch(() => null)));
    await deleteUnsafeFiles(old.map((item) => item.fileID).filter(Boolean));
  };

  // 把选中的照片打成一个 zip 放到云存储，返回 2 小时内有效的下载链接。
  const exportZip = async (event) => {
    await ensureTeacher();
    const data = event.data || {};
    const studentId = String(data.studentId || "").trim();
    if (!studentId) throw createError("INVALID_STUDENT", "学生信息不完整，请返回后重试");
    const student = await loadStudent(studentId);
    await createOneCollection(COLLECTION);
    const photos = await loadOwnedPhotos(studentId, data.photoIds);
    if (!photos.length) throw createError("INVALID_MISTAKE_PHOTO", "选中的照片已经删除，请刷新后重试");
    if (photos.length > mistakePhotos.MAX_EXPORT_PHOTOS) {
      throw createError("MISTAKE_PHOTO_EXPORT_TOO_LARGE", `一次最多打包 ${mistakePhotos.MAX_EXPORT_PHOTOS} 张，请分批下载`);
    }
    const nowMs = Date.now();
    await removeOldExports(studentId, nowMs);
    const entries = mistakePhotos.buildExportEntries(photos);
    const zipEntries = [];
    let totalBytes = 0;
    for (let index = 0; index < entries.length; index += 1) {
      const download = await cloud.downloadFile({ fileID: entries[index].photo.fileID });
      const content = download && download.fileContent;
      if (!content) throw createError("MISTAKE_PHOTO_EXPORT_FAILED", "有照片暂时读取不到，请稍后重试");
      totalBytes += content.length;
      if (totalBytes > mistakePhotos.MAX_EXPORT_BYTES) {
        throw createError("MISTAKE_PHOTO_EXPORT_TOO_LARGE", "照片总大小超过 80MB，请少选一些分批下载");
      }
      zipEntries.push({ name: entries[index].name, data: content });
    }
    zipEntries.push({
      name: "照片说明.txt",
      data: Buffer.from(`﻿${mistakePhotos.buildExportReadme(student.name, entries)}`, "utf8"),
    });
    const zip = mistakePhotos.buildZip(zipEntries, nowMs);
    const dateLabel = mistakePhotos.formatHongKongDate(nowMs);
    const cloudPath = `${mistakePhotos.EXPORT_PATH_PREFIX}${mistakePhotos.safeSegment(studentId)}/${dateLabel}-${nowMs}.zip`;
    const upload = await cloud.uploadFile({ cloudPath, fileContent: zip });
    await createOneCollection(EXPORT_COLLECTION);
    await db.collection(EXPORT_COLLECTION).add({
      data: {
        studentId,
        fileID: upload.fileID,
        cloudPath,
        photoCount: entries.length,
        createdAt: db.serverDate(),
        createdAtMs: nowMs,
      },
    });
    const urlResult = await cloud.getTempFileURL({
      fileList: [{ fileID: upload.fileID, maxAge: mistakePhotos.EXPORT_LINK_SECONDS }],
    });
    const file = (urlResult.fileList || [])[0] || {};
    if (!file.tempFileURL) throw createError("MISTAKE_PHOTO_EXPORT_FAILED", "压缩包已生成，下载链接获取失败，请重试");
    return {
      success: true,
      photoCount: entries.length,
      zipBytes: zip.length,
      downloadUrl: file.tempFileURL,
      fileName: `${student.name || "学生"}-错题照片-${dateLabel}.zip`,
      linkMinutes: Math.round(mistakePhotos.EXPORT_LINK_SECONDS / 60),
    };
  };

  return {
    deletePhotos,
    exportZip,
    listPhotos,
    markOrganized,
    submitPhotos,
  };
};

module.exports = { createMistakePhotoService };
