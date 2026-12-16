function initCinemaSlider() {
  const slider = document.getElementById("cinema-slider");
  if (!slider) return;

  const slides = slider.querySelectorAll(".slide");
  const prevBtn = document.getElementById("slider-prev");
  const nextBtn = document.getElementById("slider-next");
  const dotsContainer = document.getElementById("slider-dots");
  const counter = document.getElementById("slider-counter");

  if (slides.length === 0 || !prevBtn || !nextBtn || !dotsContainer || !counter) {
    return;
  }

  let currentIndex = 0;
  const dots = [];

  // точки слайдов
  for (let index = 0; index < slides.length; index++) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "slider-dot";

    dot.addEventListener("click", () => showSlide(index));
    dotsContainer.appendChild(dot);
    dots.push(dot);
  }

  function showSlide(index) {
    // последний слайд
    if (index < 0) {
      currentIndex = slides.length - 1;
    } else if (index >= slides.length) {
      // первый слайд
      currentIndex = 0;
    } else {
      currentIndex = index;
    }

    slides.forEach((slide, slideIndex) => {
      if (slideIndex === currentIndex) {
        slide.classList.add("is-active");
      } else {
        slide.classList.remove("is-active");
      }
    });

    dots.forEach((dot, dotIndex) => {
      if (dotIndex === currentIndex) {
        dot.classList.add("is-active");
      } else {
        dot.classList.remove("is-active");
      }
    });

    counter.textContent = (currentIndex + 1) + " / " + slides.length;
  }

  prevBtn.addEventListener("click", () => showSlide(currentIndex - 1));
  nextBtn.addEventListener("click", () => showSlide(currentIndex + 1));

  // управление стрелками
  document.addEventListener("keydown", (event) => {
    const tagName = document.activeElement.tagName;

    if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
      return;
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      showSlide(currentIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      showSlide(currentIndex + 1);
    }
  });

  showSlide(0);
}

function initScrollToTop() {
  const button = document.getElementById("scroll-top-btn");
  if (!button) return;

  function updateVisibility() {
    if (window.scrollY > 300) {
      button.classList.add("is-visible");
    } else {
      button.classList.remove("is-visible");
    }
  }

  window.addEventListener("scroll", updateVisibility);
  button.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  updateVisibility();
}

initCinemaSlider();
initScrollToTop();