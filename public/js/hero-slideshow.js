(function () {
  const slideshowRoots = document.querySelectorAll("[data-hero-slideshow]");
  const instances = new Set();

  class HeroSlideshow {
    constructor(backdrop) {
      this.backdrop = backdrop;
      this.section = backdrop.closest(".home-hero");
      this.header = document.querySelector(".site-header-home");
      this.regions = [this.section, this.header].filter(Boolean);
      this.slides = JSON.parse(backdrop.dataset.slides || "[]");
      this.frames = Array.from(backdrop.querySelectorAll("[data-hero-frame]"));
      this.currentFrame = this.frames.find((frame) => frame.classList.contains("is-active"));
      this.stagingFrame = this.frames.find((frame) => frame !== this.currentFrame);
      this.caption = this.section?.querySelector("[data-hero-caption]");
      this.indicators = Array.from(
        this.section?.querySelectorAll("[data-hero-indicator]") || []
      );
      this.previousButton = this.section?.querySelector("[data-hero-previous]");
      this.nextButton = this.section?.querySelector("[data-hero-next]");
      this.toggleButton = this.section?.querySelector("[data-hero-toggle]");
      this.pauseIcon = this.section?.querySelector("[data-hero-pause-icon]");
      this.playIcon = this.section?.querySelector("[data-hero-play-icon]");
      this.motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.abortController = new AbortController();
      this.activeIndex = 0;
      this.timer = null;
      this.transitionCleanupTimer = null;
      this.focusCheckTimer = null;
      this.preloadEntry = null;
      this.outgoingFrame = null;
      this.transitionRequest = 0;
      this.failedSlides = new Set();
      this.userPaused = false;
      this.isHovered = false;
      this.hasFocus = false;
      this.isVisible = !document.hidden;
      this.destroyed = false;

      if (
        this.slides.length < 2 ||
        !this.section ||
        !this.currentFrame ||
        !this.stagingFrame ||
        !this.previousButton ||
        !this.nextButton ||
        !this.toggleButton
      ) {
        this.abortController.abort();
        return;
      }

      this.bindEvents();
      this.updateToggle();
      this.preloadNext();
      this.scheduleNext();
    }

    bindEvents() {
      const { signal } = this.abortController;

      this.previousButton.addEventListener("click", () => this.move(-1, true), { signal });
      this.nextButton.addEventListener("click", () => this.move(1, true), { signal });
      this.toggleButton.addEventListener("click", () => {
        if (this.motionPreference.matches) return;
        this.userPaused = !this.userPaused;
        this.updateToggle();
        this.scheduleNext();
      }, { signal });

      this.indicators.forEach((indicator) => {
        indicator.addEventListener("click", () => {
          this.showSlide(Number(indicator.dataset.heroIndicator), true);
        }, { signal });
      });

      this.regions.forEach((region) => {
        region.addEventListener("pointerenter", () => {
          this.isHovered = true;
          this.scheduleNext();
        }, { signal });

        region.addEventListener("pointerleave", () => this.refreshInteractionState(), { signal });
        region.addEventListener("focusin", () => {
          this.hasFocus = true;
          this.scheduleNext();
        }, { signal });
        region.addEventListener("focusout", () => this.refreshInteractionState(), { signal });
      });

      document.addEventListener("visibilitychange", () => {
        this.isVisible = !document.hidden;
        this.scheduleNext();
      }, { signal });

      this.motionPreference.addEventListener("change", () => {
        this.updateToggle();
        this.scheduleNext();
      }, { signal });

      window.addEventListener("pagehide", () => this.destroy(), {
        signal,
        once: true,
      });
    }

    refreshInteractionState() {
      window.clearTimeout(this.focusCheckTimer);
      this.focusCheckTimer = window.setTimeout(() => {
        this.isHovered = this.regions.some((region) => region.matches(":hover"));
        this.hasFocus = this.regions.some((region) =>
          region.contains(document.activeElement)
        );
        this.scheduleNext();
      }, 0);
    }

    canAutoplay() {
      return (
        !this.destroyed &&
        !this.userPaused &&
        !this.isHovered &&
        !this.hasFocus &&
        this.isVisible &&
        !this.motionPreference.matches
      );
    }

    scheduleNext() {
      window.clearTimeout(this.timer);
      this.timer = null;
      if (!this.canAutoplay()) return;

      this.timer = window.setTimeout(() => {
        const nextIndex = this.findAvailableIndex(1);
        if (nextIndex !== null) this.showSlide(nextIndex, false);
      }, 6000);
    }

    findAvailableIndex(direction) {
      for (let step = 1; step <= this.slides.length; step += 1) {
        const index =
          (this.activeIndex + direction * step + this.slides.length * 2) %
          this.slides.length;
        if (index !== this.activeIndex && !this.failedSlides.has(index)) return index;
      }
      return null;
    }

    preload(index) {
      if (this.preloadEntry?.index === index) return this.preloadEntry.promise;

      if (this.preloadEntry) {
        this.preloadEntry.image.onload = null;
        this.preloadEntry.image.onerror = null;
        this.preloadEntry.image.removeAttribute("src");
        this.preloadEntry.resolve(null);
      }

      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = "low";
      let resolveImage;
      let settled = false;
      const promise = new Promise((resolve) => {
        resolveImage = resolve;
        const settle = (result) => {
          if (settled) return;
          settled = true;
          resolve(result);
        };
        const decode = () => {
          if (!image.naturalWidth) return settle(null);
          if (typeof image.decode !== "function") return settle(image);
          image.decode().then(() => settle(image)).catch(() => settle(null));
        };
        image.onload = decode;
        image.onerror = () => settle(null);
        resolveImage = settle;
      });

      this.preloadEntry = { index, image, promise, resolve: resolveImage };
      image.src = this.slides[index].imagePath;
      if (image.complete) {
        queueMicrotask(() => {
          if (image.naturalWidth && typeof image.decode === "function") {
            image.decode().then(() => resolveImage(image)).catch(() => resolveImage(null));
          } else {
            resolveImage(image.naturalWidth ? image : null);
          }
        });
      }
      return promise;
    }

    preloadNext() {
      const nextIndex = this.findAvailableIndex(1);
      if (nextIndex !== null) this.preload(nextIndex);
    }

    async move(direction, manual) {
      const index = this.findAvailableIndex(direction);
      if (index !== null) await this.showSlide(index, manual);
    }

    async showSlide(index, manual) {
      if (index < 0 || index >= this.slides.length || index === this.activeIndex) {
        if (manual) this.scheduleNext();
        return;
      }

      window.clearTimeout(this.timer);
      this.timer = null;
      const request = ++this.transitionRequest;
      const image = await this.preload(index);

      if (request !== this.transitionRequest || this.destroyed) return;
      if (!image) {
        this.failedSlides.add(index);
        this.preloadEntry = null;
        this.preloadNext();
        this.scheduleNext();
        return;
      }

      this.finishPreviousTransition();
      const slide = this.slides[index];
      const nextImage = image;
      nextImage.alt = slide.altText;
      nextImage.draggable = false;

      const nextFrame = this.stagingFrame;
      const previousFrame = this.currentFrame;
      nextFrame.replaceChildren(nextImage);
      nextFrame.style.setProperty("--desktop-focal-point", slide.desktopFocalPoint);
      nextFrame.style.setProperty("--mobile-focal-point", slide.mobileFocalPoint);
      nextFrame.removeAttribute("inert");
      nextFrame.setAttribute("aria-hidden", "false");

      previousFrame.classList.remove("is-active");
      previousFrame.setAttribute("aria-hidden", "true");
      previousFrame.setAttribute("inert", "");

      this.currentFrame = nextFrame;
      this.stagingFrame = previousFrame;
      this.outgoingFrame = previousFrame;
      this.activeIndex = index;
      this.preloadEntry = null;

      this.indicators.forEach((indicator, indicatorIndex) => {
        const isActive = indicatorIndex === index;
        indicator.classList.toggle("is-active", isActive);
        indicator.setAttribute("aria-current", String(isActive));
      });
      if (this.caption) this.caption.textContent = slide.locationCaption;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (request !== this.transitionRequest || this.destroyed) return;
          nextFrame.classList.add("is-active");
        });
      });

      this.transitionCleanupTimer = window.setTimeout(() => {
        if (this.outgoingFrame !== previousFrame) return;
        previousFrame.replaceChildren();
        previousFrame.classList.remove("is-active");
        this.outgoingFrame = null;
        this.preloadNext();
        this.scheduleNext();
      }, 850);

      if (manual) this.scheduleNext();
    }

    finishPreviousTransition() {
      window.clearTimeout(this.transitionCleanupTimer);
      this.transitionCleanupTimer = null;
      if (!this.outgoingFrame) return;

      this.outgoingFrame.replaceChildren();
      this.outgoingFrame.classList.remove("is-active");
      this.outgoingFrame.setAttribute("aria-hidden", "true");
      this.outgoingFrame.setAttribute("inert", "");
      this.outgoingFrame = null;
    }

    updateToggle() {
      const reducedMotion = this.motionPreference.matches;
      this.toggleButton.disabled = reducedMotion;
      this.toggleButton.setAttribute(
        "aria-label",
        reducedMotion
          ? "Autoplay is disabled by your reduced motion setting"
          : this.userPaused
            ? "Play slideshow"
            : "Pause slideshow"
      );
      this.toggleButton.title = reducedMotion
        ? "Autoplay disabled for reduced motion"
        : this.userPaused
          ? "Play slideshow"
          : "Pause slideshow";
      this.pauseIcon.hidden = this.userPaused || reducedMotion;
      this.playIcon.hidden = !this.userPaused && !reducedMotion;
    }

    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.transitionRequest += 1;
      window.clearTimeout(this.timer);
      window.clearTimeout(this.transitionCleanupTimer);
      window.clearTimeout(this.focusCheckTimer);
      this.abortController.abort();
      if (this.preloadEntry) {
        this.preloadEntry.image.onload = null;
        this.preloadEntry.image.onerror = null;
        this.preloadEntry.image.removeAttribute("src");
        this.preloadEntry.resolve(null);
        this.preloadEntry = null;
      }
      instances.delete(this);
    }
  }

  function mountSlideshows() {
    slideshowRoots.forEach((root) => {
      if (root.heroSlideshow && !root.heroSlideshow.destroyed) return;
      const slideshow = new HeroSlideshow(root);
      root.heroSlideshow = slideshow;
      if (!slideshow.destroyed && slideshow.slides.length > 1) instances.add(slideshow);
    });
  }

  mountSlideshows();
  window.HeroSlideshow = HeroSlideshow;
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) mountSlideshows();
  });
})();
