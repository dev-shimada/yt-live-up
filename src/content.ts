/**
 * YouTube の左サイドバー（ガイド）で配信中のチャンネルを上に移動する
 *
 * line-end-style 属性の値:
 *   "none"  — 通常
 *   "dot"   — 新しいコンテンツあり
 *   "badge" — 配信中
 *
 * DOM 構造（A/B テストや段階的な配信に備えて両方に対応）:
 *
 * 新レイアウト: ガイド全体が 1 セクションで、チャンネルは #section-items の中
 * ytd-guide-section-renderer
 *   #items
 *     ytd-guide-entry-renderer (ホームなど)
 *     ytd-guide-collapsible-section-entry-renderer (「登録チャンネル」)
 *       #header > ytd-guide-entry-renderer (a[href="/feed/subscriptions"])
 *       #section-items-wrapper > #section-items
 *         ytd-guide-entry-renderer (各チャンネル、表示中)
 *         ytd-guide-collapsible-entry-renderer (もっと見る)
 *
 * [旧レイアウト対応] ここから（不要になったら「ここまで」までを削除）
 * 旧レイアウト: 登録チャンネル専用のセクションで、チャンネルは #items の直下
 * ytd-guide-section-renderer
 *   #items
 *     ytd-guide-collapsible-section-entry-renderer (ヘッダー「登録チャンネル」)
 *     ytd-guide-entry-renderer (各チャンネル、表示中)
 *     ytd-guide-collapsible-entry-renderer (もっと見る)
 * [旧レイアウト対応] ここまで
 *
 * 「もっと見る」の中:
 * ytd-guide-collapsible-entry-renderer
 *   #expander-item
 *   #expanded
 *     #expandable-items
 *       ytd-guide-entry-renderer (折りたたみ中、初回展開時に読み込まれる)
 *     #collapser-item
 */

const LOG_PREFIX = "[yt-live-up]";

function findSubscriptionsItems(): Element | null {
  const links = document.querySelectorAll(
    'ytd-guide-section-renderer a[href="/feed/subscriptions"]'
  );

  for (const link of Array.from(links)) {
    // 新レイアウト（空の #section-items は対象外）
    const nested = link
      .closest("ytd-guide-collapsible-section-entry-renderer")
      ?.querySelector("#section-items");
    if (nested && getVisibleEntries(nested).length > 0) return nested;

    // [旧レイアウト対応] ここから（不要になったら「ここまで」までを削除）
    // 「ホーム」を含むセクションは登録チャンネル専用ではないので除外
    const section = link.closest("ytd-guide-section-renderer");
    if (section && !section.querySelector('a[href="/"]')) {
      return link.closest("#items");
    }
    // [旧レイアウト対応] ここまで
  }
  return null;
}

function getVisibleEntries(items: Element): HTMLElement[] {
  return Array.from(items.children).filter(
    (el) =>
      el.tagName.toLowerCase() === "ytd-guide-entry-renderer" &&
      !el.hasAttribute("is-header")
  ) as HTMLElement[];
}

function getCollapsedEntries(items: Element): HTMLElement[] {
  const expandableItems = items.querySelector(
    "ytd-guide-collapsible-entry-renderer #expandable-items"
  );
  if (!expandableItems) return [];
  return Array.from(expandableItems.children).filter(
    (el) => el.tagName.toLowerCase() === "ytd-guide-entry-renderer"
  ) as HTMLElement[];
}

function isLive(entry: HTMLElement): boolean {
  return entry.getAttribute("line-end-style") === "badge";
}

let mainObserver: MutationObserver | null = null;
let observeTarget: Element | null = null;
let isSorting = false;

function pauseObserver(): void {
  mainObserver?.disconnect();
}

function resumeObserver(): void {
  if (mainObserver && observeTarget) {
    mainObserver.observe(observeTarget, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["line-end-style"],
    });
  }
}

function sort(): void {
  if (isSorting) return;

  const items = findSubscriptionsItems();
  if (!items) return;

  const visible = getVisibleEntries(items);
  const collapsed = getCollapsedEntries(items);

  const liveVisible = visible.filter(isLive);
  const liveCollapsed = collapsed.filter(isLive);
  const normalVisible = visible.filter((e) => !isLive(e));

  const allLive = [...liveVisible, ...liveCollapsed];
  if (allLive.length === 0) return;

  // 既にソート済みで折りたたみ内にもライブがなければスキップ
  if (liveCollapsed.length === 0) {
    const desired = [...liveVisible, ...normalVisible];
    if (visible.every((e, i) => e === desired[i])) return;
  }

  console.log(
    LOG_PREFIX,
    "配信中チャンネルを上に移動:",
    allLive.map(
      (e) => e.querySelector("yt-formatted-string.title")?.textContent?.trim()
    )
  );

  isSorting = true;
  pauseObserver();

  const collapsible = items.querySelector(
    "ytd-guide-collapsible-entry-renderer"
  );

  // 折りたたみ内のライブを引き上げる分、表示末尾の非ライブを退避
  if (liveCollapsed.length > 0) {
    const expandableItems = items.querySelector(
      "ytd-guide-collapsible-entry-renderer #expandable-items"
    );
    if (expandableItems) {
      const toCollapse = normalVisible.splice(
        normalVisible.length - liveCollapsed.length,
        liveCollapsed.length
      );
      for (const entry of toCollapse) {
        expandableItems.insertBefore(entry, expandableItems.firstChild);
      }
    }
  }

  // 表示エリアをライブ → 通常の順で並び替え
  const newOrder = [...allLive, ...normalVisible];
  for (const entry of newOrder) {
    if (collapsible) {
      items.insertBefore(entry, collapsible);
    } else {
      items.appendChild(entry);
    }
  }

  isSorting = false;
  resumeObserver();
}

function observe(): void {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const debouncedSort = (): void => {
    if (isSorting) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => sort(), 500);
  };

  mainObserver = new MutationObserver(() => debouncedSort());

  const waitForGuide = (): void => {
    const guide = document.querySelector(
      "ytd-guide-renderer, tp-yt-app-drawer"
    );
    if (guide) {
      observeTarget = guide;
      resumeObserver();
      console.log(LOG_PREFIX, "監視開始");
      sort();
    } else {
      setTimeout(waitForGuide, 1000);
    }
  };

  waitForGuide();

  document.addEventListener("yt-navigate-finish", () => debouncedSort());
}

observe();
