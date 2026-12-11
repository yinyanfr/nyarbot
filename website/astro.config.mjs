import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { sidebar } from "./src/course.mjs";

export default defineConfig({
  site: "https://yinyanfr.github.io",
  base: "/nyarbot",
  integrations: [
    starlight({
      title: "小猫咪也能学会的AI应用工程",
      description:
        "面向有编程基础的 AI 初学者，从模型调用到独立开发，以渐进式实践学习 AI 应用工程。",
      defaultLocale: "root",
      locales: {
        root: { label: "简体中文", lang: "zh-CN" },
      },
      disable404Route: true,
      components: {
        Header: "./src/components/CourseHeader.astro",
        Banner: "./src/components/ArchiveBanner.astro",
      },
      customCss: ["./src/styles/reading.css"],
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/yinyanfr/nyarbot" }],
      sidebar,
    }),
  ],
});
