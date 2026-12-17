// 家长拍错题：选择照片、压缩、上传到云存储 mistake-photos/学生/年月/。
// 每张照片存一份清楚的原图（老师下载整理用）和一份小图（列表显示与内容安全检查用）。
const MAX_PHOTOS_PER_SUBMIT = 9;
const ORIGINAL_MAX_EDGE = 2000;
const PREVIEW_MAX_EDGE = 750;

// 与云函数 mistakePhotos.safeSegment 保持一致。
const safeSegment = (value, fallback = "student") => {
  const text = String(value || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return text || fallback;
};

const isCancel = (error) => /cancel/i.test(String(error && error.errMsg || ""));

const chooseImages = (count) => new Promise((resolve, reject) => {
  const safeCount = Math.max(1, Math.min(MAX_PHOTOS_PER_SUBMIT, Number(count) || 1));
  wx.chooseMedia({
    count: safeCount,
    mediaType: ["image"],
    sourceType: ["album", "camera"],
    sizeType: ["original", "compressed"],
    success: (res) => resolve((res.tempFiles || []).map((file) => file.tempFilePath).filter(Boolean)),
    fail: (error) => (isCancel(error) ? resolve([]) : reject(error)),
  });
});

const getImageInfo = (src) => new Promise((resolve) => {
  if (typeof wx.getImageInfo !== "function") {
    resolve(null);
    return;
  }
  wx.getImageInfo({ src, success: resolve, fail: () => resolve(null) });
});

const compressImage = (src, maxEdge, quality) => {
  if (typeof wx.compressImage !== "function") return Promise.resolve(src);
  return getImageInfo(src).then((info) => {
    const width = Math.max(0, Number(info && info.width) || 0);
    const height = Math.max(0, Number(info && info.height) || 0);
    const sizeOptions = width >= height
      ? (width > maxEdge ? { compressedWidth: maxEdge } : {})
      : (height > maxEdge ? { compressedHeight: maxEdge } : {});
    return new Promise((resolve) => {
      wx.compressImage(Object.assign({
        src,
        quality,
        success: (res) => resolve(res.tempFilePath || src),
        fail: () => resolve(src),
      }, sizeOptions));
    });
  });
};

const getFileSize = (path) => {
  try {
    return Number(wx.getFileSystemManager().statSync(path).size) || 0;
  } catch (error) {
    return 0;
  }
};

const getMonthLabel = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

// 上传一张照片的原图和小图，返回提交给云函数的记录。
const uploadMistakePhoto = (studentId, localPath, index, stamp) => {
  const base = `mistake-photos/${safeSegment(studentId)}/${getMonthLabel()}/${stamp}-${index + 1}`;
  return compressImage(localPath, ORIGINAL_MAX_EDGE, 80).then((originalPath) => (
    compressImage(localPath, PREVIEW_MAX_EDGE, 60).then((previewPath) => {
      const cloudPath = `${base}.jpg`;
      const previewCloudPath = `${base}-preview.jpg`;
      return wx.cloud.uploadFile({ cloudPath, filePath: originalPath })
        .then((original) => wx.cloud.uploadFile({ cloudPath: previewCloudPath, filePath: previewPath })
          .then((preview) => ({
            fileID: original.fileID,
            cloudPath,
            previewFileID: preview.fileID,
            previewCloudPath,
            fileSize: getFileSize(originalPath),
          })));
    })
  ));
};

module.exports = {
  MAX_PHOTOS_PER_SUBMIT,
  chooseImages,
  safeSegment,
  uploadMistakePhoto,
};
