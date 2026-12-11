import versions from "../versions.json" with { type: "json" };

// 两套文章和搜索均独立；目标版本没有该页时回到该版首页，不携带旧锚点。
export function versionLinks(pathname) {
  const legacy =
    pathname === versions.legacy.base.slice(0, -1) || pathname.startsWith(versions.legacy.base);
  const base = legacy ? versions.legacy.base : versions.current.base;
  const slug = pathname.startsWith(base) ? pathname.slice(base.length).replace(/\/$/, "") : "";
  return {
    legacy,
    current:
      versions.current.base +
      ((!legacy || versions.current.pages.includes(slug)) && slug ? `${slug}/` : ""),
    archive:
      versions.legacy.base + (versions.legacy.pages.includes(slug) && slug ? `${slug}/` : ""),
  };
}
export { versions };
