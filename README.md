# Mi Roulotte Studio

The administration dashboard for Mi Roulotte, designed to manage trips, stages, content, media, and comments within the travel blog ecosystem.

## 📦 Modules

This project is organized into separate repositories inside the [Mi Roulotte](https://github.com/MiRoulotte) organization:

- **`api`** → Backend API built with [Hono](https://hono.dev/), [Drizzle ORM](https://orm.drizzle.team/), and [Cloudflare Workers](https://workers.cloudflare.com/) (D1, R2, Turnstile) + [Resend](https://resend.com/) for emails.
- **`blog`** → Main public blog built with [Astro](https://astro.build/), displaying trips, stages, stories, and comments.
- **`studio`** → Admin panel built with [Angular](https://angular.dev/) and headless [Tiptap](https://tiptap.dev/) for managing trips, stages, content, media, and comments.

## ✨ Features

- 🧭 Trip & stage management: create and edit travel routes and stages
- 🖋️ Notion-style custom block editor built with headless [Tiptap](https://tiptap.dev/)
- 🖼️ Media gallery backed by Cloudflare R2
- 💬 Comments dashboard: moderate and reply to reader feedback
- ⚡ Fast UI built with Angular (standalone, zoneless, signals) + Tailwind CSS
- ☁️ Runs on [Cloudflare](https://cloudflare.com/) (Workers Static Assets)

## 🚀 Installation

1. Clone the repository:

    ```bash
    git clone https://github.com/MiRoulotte/studio.git
    cd studio
    ```

2. Install dependencies:

    ```bash
    npm install
    ```

3. Run the development server:

    ```bash
    npm run dev
    ```

4. Open `http://localhost:3020` in your browser.

## 📦 Scripts

- `npm run dev` – Start development server
- `npm run build` – Build for production
- `npm run preview` – Preview production build locally
- `npm run deploy` – Deploy production build to Cloudflare

## 📜 License

![Creative Commons License](https://i.creativecommons.org/l/by-nc-sa/4.0/88x31.png)

[Mi Roulotte](https://miroulotte.es) by Alejandro Diez Bermejo is licensed under a [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License](http://creativecommons.org/licenses/by-nc-sa/4.0/).
