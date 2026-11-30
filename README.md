# 低地研职 · Lowlands Research

面向求职者的荷兰 PhD 与 Postdoc 岗位索引。访客可以直接搜索，按类型、机构、城市和截止日期筛选，前往招聘方页面申请。接通 Supabase 后，登录用户可以独立管理收藏和申请阶段。记录随账户保存，岗位退出公开列表后仍保留个人快照。

[公开预览](https://cuibo121381.github.io/lowlands-research/) · [更新与部署记录](https://github.com/Cuibo121381/lowlands-research/actions/workflows/catalogue.yml) · [岗位来源](docs/sources.md)

## 本地运行

需要 Node.js 22.12 或更高版本，以及 Python 3.12。仓库附带真实岗位快照，开发公开搜索无需注册云服务。

```sh
npm ci
npm run dev
```

要刷新数据、校验快照和生成静态站点，运行以下命令。

```sh
python scripts/sync_jobs.py
python scripts/check_feed.py
npm run build
```

## 每日更新

GitHub Actions 在每日 **05:19 UTC** 请求运行同步，荷兰冬令时为 06:19，夏令时为 07:19。GitHub 可能延迟调度。在工作流页面选择 **Run workflow** 可以立即抓取。代码推送部署仓库中已经校验的快照。采集运行独立于访客浏览，GitHub Pages 为所有访客提供同一份静态 JSON。

工作流验证快照、构建站点并保存数据版本，再部署 GitHub Pages。启用 Supabase 后，另一个作业将岗位元数据同步到 PostgreSQL。采集或构建整体失败时，访客仍能访问上个成功发布的版本。页面显示实际数据时间。

## 启用登录与私人申请记录

1. 在 Supabase 的免费项目中执行 `supabase/migrations/` 里的 SQL 迁移，按文件名排序。迁移包含数据库权限策略。
2. 在 Google Cloud 中创建 Web application 类型的 OAuth 客户端，将 Supabase 控制台 Google provider 显示的回调 URL 加入 Google 的 **Authorized redirect URIs**。在 Supabase 的 **Authentication → Sign In / Providers → Google** 填入客户端 ID 和 secret，启用 provider。公开发布时，Google 登录应用需允许目标访客登录。
3. 在 Supabase 的 **Authentication → URL Configuration** 中把正式站点设为 Site URL，在 Redirect URLs 中列出每个使用的完整回跳地址，包括 `https://cuibo121381.github.io/lowlands-research/`、正式 Cloudflare 域名根路径及需要的本地开发地址。
4. 在 GitHub 仓库的 **Settings → Secrets and variables → Actions → Variables** 设置 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。在 **Secrets** 保存后台专用的 `SUPABASE_SERVICE_ROLE_KEY`。本地开发可从 `.env.example` 复制为 `.env.local`，前端构建仅需两个公开变量。
5. 运行一次 **Update and publish vacancies**。登录后收藏一条岗位、修改申请阶段，再用同一账户从另一浏览器查看。使用另一账户应只看到该账户自己的记录。

数据库服务密钥只交给受信任的后台同步任务，避免放入前端环境、代码和仓库。岗位目录开放读取，个人记录按登录账户实施行级权限。

## Cloudflare Pages 正式发布

在 Cloudflare Pages 免费方案中用 **Connect to Git** 导入此仓库，生产分支选 `main`，构建命令为 `npm run build`，输出目录为 `dist`。配置 `NODE_VERSION=24` 及两个 `VITE_SUPABASE_*` 公开变量后部署，把分配的 `https://项目名.pages.dev/` 加入 Supabase 回跳白名单。后续快照提交会触发 Pages 的 Git 集成构建。GitHub Pages 预览使用仓库子路径，Cloudflare 使用根路径。

部署文档可参阅 [Cloudflare Pages Git 集成](https://developers.cloudflare.com/pages/configuration/git-integration/) 和 [Supabase Google 登录](https://supabase.com/docs/guides/auth/social-login/auth-google)。
