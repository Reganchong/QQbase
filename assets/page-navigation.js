(() => {
    const pages = [
        ["index.html", "首頁", "hall-sanchuan"],
        ["log.html", "現場調查", "field-survey"],
        ["query.html", "資料庫查詢與編輯", "database-search"],
        ["display.html", "普查成果展示", "showcase"],
        ["import-record.html", "匯入調查表", "literature"]
    ];
    const currentPage = location.pathname.split("/").pop() || "index.html";
    const nav = document.createElement("nav");
    nav.className = "page-navigation";
    nav.setAttribute("aria-label", "網站目錄");
    nav.innerHTML = `
        <button class="page-navigation-toggle" type="button" aria-label="頁面目錄"
                aria-expanded="false" aria-controls="page-navigation-links">
            <span aria-hidden="true"></span>
        </button>
        <ul class="page-navigation-links" id="page-navigation-links" hidden></ul>
    `;

    const toggle = nav.querySelector("button");
    const links = nav.querySelector("ul");
    for (const [path, label, icon] of pages) {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.href = path;
        const image = document.createElement("img");
        image.className = "site-icon";
        image.src = `assets/icons/${icon}.svg`;
        image.alt = "";
        link.append(image, label);
        if (path === currentPage) link.setAttribute("aria-current", "page");
        item.append(link);
        links.append(item);
    }

    function setOpen(open) {
        links.hidden = !open;
        toggle.setAttribute("aria-expanded", String(open));
    }

    toggle.addEventListener("click", () => setOpen(links.hidden));
    document.addEventListener("click", (event) => {
        if (!nav.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || links.hidden) return;
        const focusWasInside = nav.contains(document.activeElement);
        setOpen(false);
        if (focusWasInside) toggle.focus();
    });
    nav.addEventListener("focusout", (event) => {
        if (!nav.contains(event.relatedTarget)) setOpen(false);
    });
    window.addEventListener("pageshow", () => setOpen(false));
    document.body.classList.add("has-page-navigation");
    document.body.prepend(nav);
})();
