<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" height="112" alt="RutaWave logo">
</p>

<h1 align="center">RutaWave for Windows</h1>

<p align="center"><b>YouTube Music як справжній застосунок Windows: власне вікно, трей, міні-плеєр і медіаклавіші.</b></p>

<p align="center">
  <a href="README.md"><img alt="English" src="https://img.shields.io/badge/English-3b3b3b?style=for-the-badge"></a>
  <a href="README.uk.md"><img alt="Українська" src="https://img.shields.io/badge/%D0%A3%D0%BA%D1%80%D0%B0%D1%97%D0%BD%D1%81%D1%8C%D0%BA%D0%B0-E8253F?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/zavada123/ruta-wave-rs/releases"><img alt="Release" src="https://img.shields.io/github/v/release/zavada123/ruta-wave-rs?include_prereleases&label=release&color=E8253F"></a>
  <a href="https://github.com/zavada123/ruta-wave-rs/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/zavada123/ruta-wave-rs/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10_%7C_11-0078D4">
  <img alt="Rust and Tauri 2" src="https://img.shields.io/badge/Rust-Tauri_2-000000?logo=rust&logoColor=white">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

<p align="center">
  <a href="https://github.com/zavada123/ruta-wave-rs/releases"><b>⬇️ Завантажити для Windows</b></a>
</p>

<p align="center">
  <img src="docs/screenshots/uk/home.jpg" width="92%" alt="Головна">
</p>

> [!NOTE]
> Це порт на Windows застосунку **[RutaWave](https://github.com/AratKruglik/ruta-wave)** для macOS,
> автор **[Олексій Круглик](https://github.com/AratKruglik)**. Ідея, дизайн, логотип і кольори його,
> використані за ліцензією MIT. Порт не пов'язаний з автором оригіналу, Google чи YouTube.

> [!WARNING]
> Бета: ще не все перевірено вручну на Windows.

## ✨ Можливості

| 🎧 Слухати                                             | 🧭 Знаходити                                         |
| ------------------------------------------------------ | ---------------------------------------------------- |
| Перемотування, гучність, повтор, перемішування, оцінки | Головна, Огляд, нові релізи, настрої та жанри        |
| Черга з перетягуванням, «Відтворити наступним»         | Чарти за країнами                                    |
| Текст у такт, караоке, схожа музика                    | Пошук з підказками та фільтрами                      |
| Останній трек повертається після перезапуску           | Сторінки виконавців, альбомів, плейлистів, подкастів |

| 📚 Бібліотека (після входу в Google)               | 🪟 У Windows                               |
| -------------------------------------------------- | ------------------------------------------ |
| Плейлисти, пісні, альбоми, виконавці, підписки     | Значок у треї та міні-плеєр                |
| Створення й редагування плейлистів, лайки, історія | Кнопки під мініатюрою на панелі задач      |
| Подкасти та «Епізоди на потім»                     | Медіаклавіші та системна картка керування  |
| Кілька профілів і брендових каналів                | Пауза під час дзвінків і продовження після |

**🚫 Щоб більше не чути.** Правий клік по пісні, і можна заблокувати пісню або виконавця. Пісні з
«Не подобається» теж пропускаються.

Пошук, огляд і відтворення працюють без входу. Інтерфейс **українською та англійською**.

<p align="center">
  <img src="docs/screenshots/uk/player.jpg" width="49%" alt="Сторінка плеєра з текстом пісні">
  <img src="docs/screenshots/uk/blocklist.jpg" width="49%" alt="Чорний список пісень і виконавців">
</p>

<p align="center">
  <img src="docs/screenshots/uk/mini.jpg" width="320" alt="Міні-плеєр">
</p>

<p align="center"><sub>На знімках вигадані демонстраційні дані.</sub></p>

## ⬇️ Встановити

1. Завантажте `RutaWave_…_x64-setup.exe` зі
   [сторінки релізів](https://github.com/zavada123/ruta-wave-rs/releases).
2. Запустіть його. Інсталятор не підписаний, тому Windows покаже попередження SmartScreen:
   натисніть **Докладніше**, потім **Усе одно виконати**.

Потрібна Windows 10 або 11 із WebView2 (у Windows 11 він уже є).

## 🔒 Приватність

- Вхід відбувається на сторінці Google в окремому вікні, пароль не проходить через код застосунку.
- Сесія лишається в профілі вбудованого браузера (WebView2) на вашому комп'ютері.
- Власного сервера застосунок не має: він звертається до YouTube Music, а нові версії шукає на
  GitHub.
- Звук іде із самого сайту YouTube Music, відкритого в прихованому вікні, тож якість і правила такі
  самі, як на сайті.

## 🛠️ Для розробників

<details>
<summary>Що потрібно, команди та будова</summary>

Потрібні:

- [rustup](https://rustup.rs); потрібну версію з `rust-toolchain.toml` він поставить сам
- Visual Studio Build Tools з компонентом «Desktop development with C++»
- Node.js 22.18 або новіший і pnpm 12 (`npm install -g pnpm@12`)

```sh
pnpm install
pnpm tauri dev      # запуск
pnpm tauri build    # target/release/rutawave.exe та інсталятор у target/release/bundle/nsis/
```

Перевірки:

```sh
pnpm check                 # типи, лінтер, форматування, тести інтерфейсу
pnpm build                 # Rust вбудовує інтерфейс, тож спершу зберіть його
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace     # також оновлює src/bindings.ts
cargo deny check           # потрібен cargo-deny
```

| Шлях                  | Що там                                                      |
| --------------------- | ----------------------------------------------------------- |
| `crates/rw-domain`    | Основні типи, без вводу й виводу                            |
| `crates/rw-innertube` | Веб-API YouTube Music: сторінки та пошук                    |
| `crates/rw-player`    | Правила відтворення, без вводу й виводу                     |
| `crates/rw-mediacard` | Картка в системному керуванні звуком і медіаклавіші         |
| `crates/rw-thumbbar`  | Кнопки під мініатюрою на панелі задач                       |
| `player`              | Скрипт прихованої сторінки плеєра, збирається в `src-tauri` |
| `src-tauri`           | Застосунок Tauri та команди, доступні інтерфейсу            |
| `src`                 | Інтерфейс: React і TypeScript                               |

`unsafe` є лише в `rw-mediacard` і `rw-thumbbar`, для викликів Windows, яких інакше не зробити.
Прихована сторінка плеєра може викликати лише одну команду, `player_report`, і кожне її
повідомлення перевіряється. Правила коду описані в [CONTRIBUTING.md](CONTRIBUTING.md).

</details>

## ⚖️ Ліцензія

[MIT](LICENSE). Оригінальний RutaWave: copyright Oleksii Kruhlyk, також під ліцензією MIT.

Це незалежний проєкт, не пов'язаний з Google чи YouTube. «YouTube» і «YouTube Music» є
торговельними марками Google LLC і згадані лише щоб пояснити, з чим працює застосунок.
