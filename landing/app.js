/* ==========================================================================
   L.U.N.A. — Landing interactions
   No dependencies. Progressively enhanced.
   ========================================================================== */

(() => {
  'use strict'

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const RELEASES = 'https://github.com/HardDisk011/LUNA/releases/latest'
  const README = 'https://github.com/HardDisk011/LUNA#readme'

  /* ------------------------------------------------------------------------
     Real application views & annotations
     Coordinates are percentages of the captured 1400x860 app viewport.
     ------------------------------------------------------------------------ */
  const VIEWS = {
    chat: {
      title: 'L.U.N.A. — Chat',
      src: 'assets/luna-chat.webp',
      alt: 'L.U.N.A. desktop chat view with a document attached and page-level source citations.',
      annotations: [
        { title: 'One rail for your work', text: 'Sessions, search, review, notes and settings stay one click away.', rect: [0, 7, 12, 93], marker: [6, 16] },
        { title: 'Document-grounded chat', text: 'Ask questions about the PDFs and files attached to the session.', rect: [13, 20, 86, 47], marker: [96, 22] },
        { title: 'Page-level citations', text: 'Answers link back to the exact page of your source material.', rect: [17, 55, 15, 6], marker: [31, 58] },
        { title: 'Model, files & commands', text: 'Pick a model, attach files or images, and tune context before sending.', rect: [13, 70, 86, 26], marker: [96, 73] },
      ],
    },
    documents: {
      title: 'L.U.N.A. — PDF viewer',
      src: 'assets/luna-documents.webp',
      alt: 'L.U.N.A. split view with a conversation on the left and a real PDF opened in the built-in viewer on the right.',
      annotations: [
        { title: 'Conversation beside the page', text: 'Keep your question and the cited document visible together.', rect: [12, 7, 55, 93], marker: [15, 10] },
        { title: 'Built-in PDF viewer', text: 'Open a cited passage as an artifact panel without leaving the app.', rect: [67, 7, 33, 93], marker: [97, 10] },
        { title: 'Read, highlight, annotate', text: 'Work directly on the rendered page while you study.', rect: [69, 22, 29, 67], marker: [70, 24] },
        { title: 'Page navigation', text: 'Move through pages and close the viewer when you are done.', rect: [68, 17, 31, 4], marker: [97, 19] },
      ],
    },
    study: {
      title: 'L.U.N.A. — Quiz',
      src: 'assets/luna-quiz.webp',
      alt: 'L.U.N.A. quiz generator and multiple-choice question screen built from an attached document.',
      annotations: [
        { title: 'Quiz from your material', text: 'Generate multiple-choice questions from the files in your session.', rect: [10, 23, 80, 10], marker: [12, 26] },
        { title: 'Choose the length', text: 'Set how many questions to generate before starting.', rect: [12, 35, 77, 4], marker: [87, 37] },
        { title: 'Active recall', text: 'Answer questions, track your score, and review what you missed.', rect: [12, 41, 77, 34], marker: [87, 44] },
      ],
    },
    review: {
      title: 'L.U.N.A. — Review',
      src: 'assets/luna-review.webp',
      alt: 'L.U.N.A. spaced repetition review panel showing due cards and session statistics.',
      annotations: [
        { title: 'Spaced repetition', text: 'SM-2 scheduling surfaces flashcards when they are due.', rect: [10, 31, 80, 10], marker: [12, 34] },
        { title: 'A clear overview', text: 'See due, new and reviewed cards before you begin.', rect: [12, 44, 77, 7], marker: [87, 47] },
        { title: 'Start a session', text: 'Grade each card as you go and keep your progress locally.', rect: [12, 52, 77, 14], marker: [87, 55] },
      ],
    },
    notes: {
      title: 'L.U.N.A. — Notes',
      src: 'assets/luna-notes.webp',
      alt: 'L.U.N.A. notes workspace with a note list and editor.',
      annotations: [
        { title: 'Notes alongside the chat', text: 'Keep your own explanations next to your study sessions.', rect: [10, 18, 80, 10], marker: [12, 21] },
        { title: 'Your note list', text: 'Create, tag and search notes across your material.', rect: [12, 31, 19, 49], marker: [13, 34] },
        { title: 'Plain-text editor', text: 'Write freely, then include everything in a local JSON backup.', rect: [31, 31, 57, 49], marker: [86, 34] },
      ],
    },
    settings: {
      title: 'L.U.N.A. — Settings',
      src: 'assets/luna-settings.webp',
      alt: 'L.U.N.A. settings dialog with provider, model and data controls.',
      annotations: [
        { title: 'Choose your provider', text: 'Switch between local inference, BYOK, or your self-hosted server.', rect: [12, 15, 25, 60], marker: [14, 18] },
        { title: 'Configure the details', text: 'Base URL, API key, model, system prompt and UI preferences.', rect: [37, 15, 52, 60], marker: [87, 18] },
        { title: 'Backup & restore', text: 'Export sessions, notes, flashcards and annotations as JSON.', rect: [37, 58, 52, 17], marker: [87, 62] },
      ],
    },
  }

  /* ------------------------------------------------------------------------
     Platform details — exact formats & commands from README.md 2.4.0
     ------------------------------------------------------------------------ */
  const PLATFORMS = {
    macos: {
      eyebrow: 'macOS · Built from source',
      title: 'Apple Silicon',
      summary: 'Electron desktop app with a bundled Python sidecar. No macOS runner in the release workflows, so builds are produced locally.',
      format: 'LUNA-2.4.0-arm64.dmg (local build)',
      arch: 'Apple Silicon (arm64)',
      modes: 'Local (llama.cpp / Ollama) and BYOK',
      actions: [
        { label: 'Build instructions', href: 'https://github.com/HardDisk011/LUNA#2-macos-desktop-edition' },
        { label: 'GitHub Releases', href: RELEASES },
      ],
      code: 'npm install\nnpm run desktop:dmg',
    },
    windows: {
      eyebrow: 'Windows · GitHub Release',
      title: 'Windows x64',
      summary: 'Electron desktop app with a bundled Windows Python runtime and backend. Choose your install directory; user data is preserved on uninstall.',
      format: 'LUNA-2.4.0-x64.exe (NSIS installer)',
      arch: 'Windows x64',
      modes: 'Local (llama.cpp / Ollama) and BYOK',
      actions: [
        { label: 'Download installer', href: RELEASES },
        { label: 'Install script', href: 'https://github.com/HardDisk011/LUNA#3-windows-desktop-edition' },
      ],
      code: 'irm https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-windows.ps1 | iex',
    },
    linux: {
      eyebrow: 'Linux · GitHub Release',
      title: 'Linux x64 / arm64',
      summary: 'Electron desktop app distributed as AppImage and .deb packages. A distro-agnostic installer picks the right architecture for you.',
      format: 'LUNA-2.4.0-linux-x86_64.AppImage / .deb',
      arch: 'x64 and arm64',
      modes: 'Local (llama.cpp / Ollama) and BYOK',
      actions: [
        { label: 'Download builds', href: RELEASES },
        { label: 'Linux install guide', href: 'https://github.com/HardDisk011/LUNA#4-linux-desktop-edition-electron' },
      ],
      code: 'curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-linux.sh | bash',
    },
    android: {
      eyebrow: 'Android · Two editions',
      title: 'LUNA in your pocket',
      summary: 'Choose BYOK to connect your own OpenAI-compatible provider, or Selfhosted to reach Ollama on a server you control over LAN or VPN.',
      format: 'app-debug.apk · luna-selfhosted-2.4.0-{debug,release}.apk',
      arch: 'Android 7.0+ (API 24)',
      modes: 'BYOK or self-hosted gateway (no local Python backend)',
      actions: [
        { label: 'Download APKs', href: RELEASES },
        { label: 'Self-hosted setup', href: 'https://github.com/HardDisk011/LUNA#6-android--selfhosted-edition' },
      ],
      code: 'curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-selfhosted-server.sh | sudo bash',
    },
    web: {
      eyebrow: 'Web / PWA · Bundled with your server',
      title: 'Self-hosted Web app',
      summary: 'The self-hosted installer bundles the browser app and admin dashboard on your Linux server. Open it in any browser and your chats, notes and flashcards sync with every connected device. There is no hosted L.U.N.A. web app.',
      format: 'luna-selfhosted-web.tar.gz · http://<server>:3210/',
      arch: 'Linux server · Python 3.9+ · Ollama',
      modes: 'Self-hosted (synced SQLite state), BYOK, local dev',
      actions: [
        { label: 'Self-hosted setup', href: 'https://github.com/HardDisk011/LUNA#6-android--selfhosted-edition' },
        { label: 'Documentation', href: README },
      ],
      code: 'curl -fsSL https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-selfhosted-server.sh | sudo bash',
    },
  }

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  const $ = (selector, root = document) => root.querySelector(selector)
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector))

  const setRect = (el, [x, y, w, h]) => {
    el.style.left = `${x}%`
    el.style.top = `${y}%`
    el.style.width = `${w}%`
    el.style.height = `${h}%`
  }

  const setMarker = (el, [x, y]) => {
    el.style.left = `${x}%`
    el.style.top = `${y}%`
  }

  /* ------------------------------------------------------------------------
     Mobile navigation drawer
     ------------------------------------------------------------------------ */
  const navToggle = $('#navToggle')
  const navDrawer = $('#navDrawer')
  if (navToggle && navDrawer) {
    const closeDrawer = () => {
      navDrawer.classList.remove('open')
      navToggle.setAttribute('aria-expanded', 'false')
      navToggle.setAttribute('aria-label', 'Open menu')
    }
    navToggle.addEventListener('click', () => {
      const open = navDrawer.classList.toggle('open')
      navToggle.setAttribute('aria-expanded', String(open))
      navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu')
    })
    navDrawer.addEventListener('click', (event) => {
      if (event.target.closest('a')) closeDrawer()
    })
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeDrawer()
    })
    window.addEventListener('resize', () => {
      if (window.innerWidth > 960) closeDrawer()
    })
  }

  /* ------------------------------------------------------------------------
     Showcase: tabs, annotations, gentle pointer tilt
     ------------------------------------------------------------------------ */
  const tabs = $$('.view-tab')
  const panel = $('#showcasePanel')
  const img = $('#showcaseImg')
  const titleEl = $('#showcaseTitle')
  const screen = $('#showcaseScreen')
  const frame = $('#showcaseFrame')
  const annotations = $$('.annotation')
  const markers = $$('.marker')
  const highlights = $$('.hl')
  const bar = $('#annotationBar')
  let activeView = 'chat'
  let activeRegion = -1

  const renderAnnotations = (view) => {
    const items = view.annotations
    if (bar) bar.style.setProperty('--count', String(items.length))
    annotations.forEach((btn, i) => {
      const item = items[i]
      btn.hidden = !item
      if (!item) return
      $('.annotation-title', btn).textContent = item.title
      $('.annotation-desc', btn).textContent = item.text
      btn.setAttribute('aria-pressed', 'false')
      btn.classList.remove('active')
    })
    markers.forEach((el, i) => {
      const item = items[i]
      el.hidden = !item
      if (!item) return
      setMarker(el, item.marker)
      el.setAttribute('aria-label', `Annotation ${i + 1}: ${item.title}`)
      el.setAttribute('aria-pressed', 'false')
      el.classList.remove('active')
    })
    highlights.forEach((el, i) => {
      const item = items[i]
      el.hidden = !item
      if (!item) return
      setRect(el, item.rect)
    })
    activeRegion = -1
  }

  const setRegion = (index) => {
    activeRegion = activeRegion === index ? -1 : index
    annotations.forEach((btn, i) => {
      const on = i === activeRegion
      btn.classList.toggle('active', on)
      btn.setAttribute('aria-pressed', String(on))
    })
    markers.forEach((el, i) => {
      const on = i === activeRegion
      el.classList.toggle('active', on)
      el.setAttribute('aria-pressed', String(on))
    })
    highlights.forEach((el, i) => el.classList.toggle('active', i === activeRegion))
  }

  const loadView = (key) => {
    const view = VIEWS[key]
    if (!view || key === activeView) return
    activeView = key
    tabs.forEach((tab) => {
      const on = tab.dataset.view === key
      tab.setAttribute('aria-selected', String(on))
      tab.tabIndex = on ? 0 : -1
    })
    if (panel) panel.setAttribute('aria-labelledby', `tab-${key}`)
    if (titleEl) titleEl.textContent = view.title
    if (img) {
      img.classList.add('is-swapping')
      const next = new Image()
      next.onload = () => {
        img.src = view.src
        img.alt = view.alt
        img.classList.remove('is-swapping')
      }
      next.onerror = () => img.classList.remove('is-swapping')
      next.src = view.src
    }
    renderAnnotations(view)
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => loadView(tab.dataset.view))
    tab.addEventListener('keydown', (event) => {
      let next = null
      if (event.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length]
      if (event.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length]
      if (event.key === 'Home') next = tabs[0]
      if (event.key === 'End') next = tabs[tabs.length - 1]
      if (next) {
        event.preventDefault()
        next.focus()
        loadView(next.dataset.view)
      }
    })
  })

  $$('[data-region]').forEach((el) => {
    el.addEventListener('click', () => setRegion(Number(el.dataset.region)))
  })

  if (frame && screen && window.matchMedia('(pointer: fine)').matches && !reducedMotion.matches) {
    screen.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return
      const box = screen.getBoundingClientRect()
      const nx = (event.clientX - box.left) / box.width - 0.5
      const ny = (event.clientY - box.top) / box.height - 0.5
      frame.style.setProperty('--rx', `${(3 - ny * 3).toFixed(2)}deg`)
      frame.style.setProperty('--ry', `${(-5 + nx * 3.5).toFixed(2)}deg`)
      frame.classList.add('is-tilting')
    })
    screen.addEventListener('pointerleave', () => frame.classList.remove('is-tilting'))
  }

  renderAnnotations(VIEWS.chat)

  /* ------------------------------------------------------------------------
     Mobile screenshot toggle
     ------------------------------------------------------------------------ */
  const mobileTabs = $$('.mobile-tab')
  const mobileImg = $('#mobileImg')
  const MOBILE = {
    chat: { src: 'assets/luna-mobile.webp', alt: 'L.U.N.A. on a mobile screen in chat view.' },
    notes: { src: 'assets/luna-mobile-notes.webp', alt: 'L.U.N.A. mobile notes view with a note list and editor.' },
  }
  mobileTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.mobile
      const item = MOBILE[key]
      if (!item || !mobileImg) return
      mobileTabs.forEach((t, j) => {
        t.setAttribute('aria-selected', String(j === i))
        t.tabIndex = j === i ? 0 : -1
      })
      mobileImg.src = item.src
      mobileImg.alt = item.alt
    })
    tab.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        const next = mobileTabs[(i + 1) % mobileTabs.length]
        next.focus()
        next.click()
      }
    })
  })

  /* ------------------------------------------------------------------------
     Platform switcher
     ------------------------------------------------------------------------ */
  const platformTabs = $$('.platform-btn')
  const pdEyebrow = $('#pdEyebrow')
  const pdTitle = $('#pdTitle')
  const pdSummary = $('#pdSummary')
  const pdFormat = $('#pdFormat')
  const pdArch = $('#pdArch')
  const pdModes = $('#pdModes')
  const pdActions = $('#pdActions')
  const pdCode = $('#pdCode')

  const renderPlatform = (key) => {
    const p = PLATFORMS[key]
    if (!p) return
    platformTabs.forEach((tab) => {
      const on = tab.dataset.platform === key
      tab.setAttribute('aria-selected', String(on))
      tab.tabIndex = on ? 0 : -1
    })
    if (pdEyebrow) pdEyebrow.textContent = p.eyebrow
    if (pdTitle) pdTitle.textContent = p.title
    if (pdSummary) pdSummary.textContent = p.summary
    if (pdFormat) pdFormat.textContent = p.format
    if (pdArch) pdArch.textContent = p.arch
    if (pdModes) pdModes.textContent = p.modes
    if (pdActions) {
      pdActions.replaceChildren()
      p.actions.forEach((action, i) => {
        const a = document.createElement('a')
        a.className = i === 0 ? 'btn btn-primary' : 'btn btn-secondary'
        a.href = action.href
        a.target = '_blank'
        a.rel = 'noopener'
        a.textContent = action.label
        pdActions.append(a)
      })
    }
    if (pdCode) {
      if (p.code) {
        pdCode.hidden = false
        pdCode.replaceChildren()
        const prompt = document.createElement('span')
        prompt.className = 'prompt'
        prompt.textContent = '$ '
        pdCode.append(prompt, document.createTextNode(p.code))
      } else {
        pdCode.hidden = true
      }
    }
  }

  platformTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => renderPlatform(tab.dataset.platform))
    tab.addEventListener('keydown', (event) => {
      let next = null
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = platformTabs[(i + 1) % platformTabs.length]
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = platformTabs[(i - 1 + platformTabs.length) % platformTabs.length]
      if (event.key === 'Home') next = platformTabs[0]
      if (event.key === 'End') next = platformTabs[platformTabs.length - 1]
      if (next) {
        event.preventDefault()
        next.focus()
        renderPlatform(next.dataset.platform)
      }
    })
  })

  renderPlatform('windows')

  /* ------------------------------------------------------------------------
     Scroll reveal
     ------------------------------------------------------------------------ */
  const revealItems = $$('.reveal')
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible')
          observer.unobserve(entry.target)
        }
      })
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.04 })
    revealItems.forEach((el) => observer.observe(el))
  } else {
    revealItems.forEach((el) => el.classList.add('visible'))
  }
})()
