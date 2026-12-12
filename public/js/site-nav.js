(function () {
  const menuButtons = document.querySelectorAll(".site-menu-toggle");

  menuButtons.forEach((button) => {
    const header = button.closest(".site-header");
    const navigation = header?.querySelector(".site-navigation");
    if (!header || !navigation) return;

    function setMenuOpen(isOpen) {
      header.classList.toggle("is-menu-open", isOpen);
      button.setAttribute("aria-expanded", String(isOpen));
      button.setAttribute("aria-label", isOpen ? "Close navigation menu" : "Open navigation menu");
    }

    button.addEventListener("click", () => {
      setMenuOpen(button.getAttribute("aria-expanded") !== "true");
    });

    navigation.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest("a")) {
        setMenuOpen(false);
      }
    });

    header.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && header.classList.contains("is-menu-open")) {
        setMenuOpen(false);
        button.focus();
      }
    });

    window.addEventListener("resize", () => {
      if (window.innerWidth > 900) setMenuOpen(false);
    });
  });
})();
