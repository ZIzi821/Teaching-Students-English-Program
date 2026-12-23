const MAX_PAGE_STACK_FOR_PUSH = 8;

function normalizeRoute(route) {
  return String(route || "").split("?")[0].replace(/^\//, "");
}

function findCachedTabIndex(pages, url, expectedOptions = {}) {
  const targetRoute = normalizeRoute(url);
  for (let index = pages.length - 2; index >= 0; index -= 1) {
    const page = pages[index];
    if (!page || normalizeRoute(page.route) !== targetRoute) continue;
    const options = page.options || {};
    const matched = Object.keys(expectedOptions).every((key) => (
      String(options[key] || "") === String(expectedOptions[key] || "")
    ));
    if (matched) return index;
  }
  return -1;
}

function switchTabPage({ url, expectedOptions = {} }) {
  const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
  const targetIndex = findCachedTabIndex(pages, url, expectedOptions);
  const delta = targetIndex >= 0 ? pages.length - 1 - targetIndex : 0;
  const fallback = () => {
    wx.redirectTo({
      url,
      fail() {
        wx.reLaunch({ url });
      },
    });
  };

  if (delta > 0) {
    wx.navigateBack({ delta, fail: fallback });
    return "back";
  }
  if (pages.length > MAX_PAGE_STACK_FOR_PUSH) {
    fallback();
    return "replace";
  }
  wx.navigateTo({ url, fail: fallback });
  return "push";
}

module.exports = {
  findCachedTabIndex,
  switchTabPage,
};
