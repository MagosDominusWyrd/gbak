document.addEventListener("DOMContentLoaded", () => {
  const input = document.getElementById("articlesSearch");
  const items = Array.from(document.querySelectorAll(".article-item"));
  const emptyMessage = document.getElementById("articlesEmpty");

  const categoryFilter = document.getElementById("categoryFilter");
  const categoryFilterButton = document.getElementById("categoryFilterButton");
  const categoryFilterDropdown = document.getElementById("categoryFilterDropdown");
  const categoryAll = document.getElementById("categoryAll");

  if (
    !input ||
    items.length === 0 ||
    !categoryFilter ||
    !categoryFilterButton ||
    !categoryFilterDropdown ||
    !categoryAll
  ) {
    return;
  }

  // Прежние названия в статьях и сохраненных ссылках по-прежнему работают.
  const tagAliases = new Map([
    ["Профессия BA", "Профессия бизнес-аналитика"],
    ["Принципы GBAK", "Философия GBAK"],
    ["ИИ", "Искусственный интеллект"]
  ]);
  const tagName = value => tagAliases.get(value) || value;

  const categoryOptions = Array.from(
    categoryFilterDropdown.querySelectorAll(".category-filter-option")
  ).filter(option => option.querySelector(".category-checkbox"));

  // Если в статьях встречаются оба написания, показываем один тег.
  const seenTags = new Set();
  categoryOptions
    .filter(option => {
      const checkbox = option.querySelector(".category-checkbox");
      const name = tagName(checkbox.value);
      if (seenTags.has(name)) {
        option.remove();
        return false;
      }
      seenTags.add(name);
      if (checkbox.value !== name) {
        checkbox.value = name;
        option.querySelector("span").textContent = name;
      }
      return true;
    })
    .sort((firstOption, secondOption) => {
      const firstCategory =
        firstOption.querySelector(".category-checkbox").value;

      const secondCategory =
        secondOption.querySelector(".category-checkbox").value;

      return firstCategory.localeCompare(secondCategory, "ru", {
        sensitivity: "base"
      });
    })
    .forEach(option => {
      categoryFilterDropdown.appendChild(option);
    });

  const categoryCheckboxes = Array.from(
    document.querySelectorAll(".category-checkbox")
  );

  const getSelectedCategories = () => {
    return categoryCheckboxes
      .filter(checkbox => checkbox.checked)
      .map(checkbox => checkbox.value);
  };

  const updateCategoryButton = () => {
    const selectedCategories = getSelectedCategories();

    if (selectedCategories.length === 0) {
      categoryFilterButton.textContent = "Все теги";
      return;
    }

    if (selectedCategories.length <= 2) {
      categoryFilterButton.textContent = selectedCategories.join(", ");
      return;
    }

    categoryFilterButton.textContent =
      `Выбрано: ${selectedCategories.length}`;
  };

  // Одинаковая обработка текста публикации и поискового запроса.
  const normalizeSearch = (text) =>
    text.toLowerCase()
      .replace(/[\s\u2010\u2011-]+/g, " ")
      .trim();

  // Заголовок нужен для порядка выдачи. Условия поиска остаются прежними.
  const searchIndex = new Map(
    items.map(item => {
      const title = item.querySelector(".article-title");
      const summary = item.querySelector(".article-summary");
      return [item, {
        title: normalizeSearch(title ? title.textContent : ""),
        text: normalizeSearch(item.getAttribute("data-search") || ""),
        summary: normalizeSearch(summary ? summary.textContent : "")
      }];
    })
  );

  const applyFilter = () => {
    const query = normalizeSearch(input.value);
    const selectedCategories = getSelectedCategories();
    const titleMatches = [];
    const remaining = [];
    let visibleItems = 0;

    // items всегда хранит исходный порядок публикаций от новых к старым.
    items.forEach(item => {
      const entry = searchIndex.get(item);
      const matchesText =
        entry.text.includes(query) || entry.summary.includes(query);

      const articleCategories = (
        item.getAttribute("data-categories") || ""
      )
        .split("|")
        .map(category => tagName(category.trim()))
        .filter(Boolean);

      const matchesCategory =
        selectedCategories.length === 0 ||
        selectedCategories.some(category =>
          articleCategories.includes(category)
        );

      const isVisible = matchesText && matchesCategory;

      item.style.display = isVisible ? "" : "none";

      if (isVisible && query && entry.title.includes(query)) {
        titleMatches.push(item);
      } else {
        remaining.push(item);
      }

      if (isVisible) {
        visibleItems += 1;
      }
    });

    const list = items[0].parentElement;
    const ordered = titleMatches.concat(remaining);
    if (ordered.some((item, index) => list.children[index] !== item)) {
      list.append(...ordered);
    }

    if (emptyMessage) {
      emptyMessage.hidden = visibleItems !== 0;
    }
  };

  const updateUrl = () => {
    const params = new URLSearchParams();
    const query = input.value.trim();
    const selectedCategories = getSelectedCategories();

    if (query.length > 0) {
      params.set("q", query);
    }

    selectedCategories.forEach(category => {
      params.append("category", category);
    });

    const queryString = params.toString();

    const newUrl = queryString
      ? `${window.location.pathname}?${queryString}`
      : window.location.pathname;

    window.history.replaceState(null, "", newUrl);
  };

  const restoreFiltersFromUrl = () => {
    const params = new URLSearchParams(window.location.search);

    input.value = params.get("q") || "";

    const categoriesFromUrl = params.getAll("category").map(tagName);

    categoryCheckboxes.forEach(checkbox => {
      checkbox.checked = categoriesFromUrl.includes(checkbox.value);
    });

    const hasSelectedCategories = categoryCheckboxes.some(
      checkbox => checkbox.checked
    );

    categoryAll.checked = !hasSelectedCategories;

    updateCategoryButton();
    applyFilter();
  };

  categoryFilterButton.addEventListener("click", () => {
    const isOpen = !categoryFilterDropdown.hidden;

    categoryFilterDropdown.hidden = isOpen;

    categoryFilterButton.setAttribute(
      "aria-expanded",
      String(!isOpen)
    );
  });

  categoryAll.addEventListener("change", () => {
    if (categoryAll.checked) {
      categoryCheckboxes.forEach(checkbox => {
        checkbox.checked = false;
      });
    }

    updateCategoryButton();
    applyFilter();
    updateUrl();
  });

  categoryCheckboxes.forEach(checkbox => {
    checkbox.addEventListener("change", () => {
      const hasSelectedCategories = categoryCheckboxes.some(
        item => item.checked
      );

      categoryAll.checked = !hasSelectedCategories;

      updateCategoryButton();
      applyFilter();
      updateUrl();
    });
  });

  input.addEventListener("input", () => {
    applyFilter();
    updateUrl();
  });

  input.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      applyFilter();
      updateUrl();
    }
  });

  document.addEventListener("click", event => {
    if (!categoryFilter.contains(event.target)) {
      categoryFilterDropdown.hidden = true;

      categoryFilterButton.setAttribute(
        "aria-expanded",
        "false"
      );
    }
  });

  window.addEventListener("popstate", restoreFiltersFromUrl);

  restoreFiltersFromUrl();
});
