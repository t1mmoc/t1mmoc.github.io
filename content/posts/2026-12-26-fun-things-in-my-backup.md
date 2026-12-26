---
title: "【AIGC】翻备份翻出一些好玩的东西"
date: 2026-12-26T22:45:00+08:00
lastmod: 2026-12-26T22:45:00+08:00
draft: false
description: "整理旧备份时翻出的 TD 工作室旧站，把十来个页面加密收进博客，登录白名单后可看。"
tags: ["AIGC", "Hugo", "静态站", "备份"]
categories: ["折腾记录"]
aliases: ["/posts/tdstudio/"]
---

整理旧备份的时候，翻出一个 2021 年前后的 TD 工作室旧站。ThinkPHP 的壳子还在，真正有内容的其实就是 `public/` 下的几页静态网页：有告白气球，有 Undertale 小游戏，有音乐餐吧和几个课程作业页。它们本来就不查数据库，最适合直接收进博客。

我给这些页面加了一层「登录 + 白名单」的解锁：页面本身是加密的，只有授权的 TD 账号登录后才能看到明文；10 个页面都是独立文章，但不会出现在首页列表、站内搜索、RSS 或 sitemap 里。下面这些就是入口：

- [欢迎来到 TD 工作室](/posts/2026-12-26-tdstudio-home/)
- [我喜欢你](/posts/2026-12-26-tdstudio-love/)
- [告白气球](/posts/2026-12-26-tdstudio-love-balloon/)
- [Sans（Undertale 小游戏）](/posts/2026-12-26-tdstudio-sans/)
- [ZY1 · 音乐餐吧](/posts/2026-12-26-tdstudio-zy1/)
- [ZY2 · QQ飞车非官网](/posts/2026-12-26-tdstudio-zy2/)
- [ZY2 · 洛杉矶极限视频](/posts/2026-12-26-tdstudio-zy2-video/)
- [ZY3 · LPL 非官网](/posts/2026-12-26-tdstudio-zy3/)
- [ZY4 · 比特币商城](/posts/2026-12-26-tdstudio-zy4/)
- [ZY4 · 比特币注册](/posts/2026-12-26-tdstudio-zy4-register/)

说句实话，这些东西放到今天不算什么大项目，但看到当年手写的表单、飘来飘去的告白气球和那个还没补全的 Sans 彩蛋，还是有种打开时间胶囊的感觉。旧备份里该脱敏的已经脱敏，剩下的就留给同样喜欢翻旧账的人吧。
