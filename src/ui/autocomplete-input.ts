/**
 * Class for managing autocomplete in input field
 */
export class AutocompleteInput {
  private suggestionsList: HTMLElement;
  private inputEl: HTMLInputElement;
  private onValueChange: (value: string) => void;
  private getSuggestions: () => string[];
  private blurTimeoutId: number | null = null;
  private disconnectObserver: MutationObserver | null = null;

  constructor(
    container: HTMLElement,
    inputEl: HTMLInputElement,
    getSuggestions: () => string[],
    onValueChange: (value: string) => void,
  ) {
    this.inputEl = inputEl;
    this.onValueChange = onValueChange;
    this.getSuggestions = getSuggestions;
    this.suggestionsList = this.createSuggestionsList(container);
    this.attachEventListeners();
    this.setupAutoCleanupOnDetach();
  }

  /**
   * Updates suggestion list if it's visible
   */
  public refresh(): void {
    if (!this.suggestionsList.hasClass('dns-hidden')) {
      this.handleInput();
    }
  }

  /**
   * Checks if suggestion list is visible
   */
  public isVisible(): boolean {
    return !this.suggestionsList.hasClass('dns-hidden');
  }

  private createSuggestionsList(container: HTMLElement): HTMLElement {
    return container.createDiv({
      cls: 'dns-suggestions-list dns-hidden',
    });
  }

  private attachEventListeners(): void {
    this.inputEl.addEventListener('input', this.handleInput);
    this.inputEl.addEventListener('focus', this.handleFocus);
    this.inputEl.addEventListener('blur', this.handleBlur);
    window.addEventListener('resize', this.handleResize);
  }

  private setupAutoCleanupOnDetach(): void {
    const rootNode = this.inputEl.ownerDocument.body;
    this.disconnectObserver = new MutationObserver(() => {
      if (!this.inputEl.isConnected) {
        this.dispose();
      }
    });
    this.disconnectObserver.observe(rootNode, { childList: true, subtree: true });
  }

  private dispose(): void {
    if (!this.disconnectObserver) {
      return;
    }

    this.inputEl.removeEventListener('input', this.handleInput);
    this.inputEl.removeEventListener('focus', this.handleFocus);
    this.inputEl.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('resize', this.handleResize);

    if (this.blurTimeoutId !== null) {
      window.clearTimeout(this.blurTimeoutId);
      this.blurTimeoutId = null;
    }

    this.disconnectObserver.disconnect();
    this.disconnectObserver = null;
  }

  private handleResize = (): void => {
    if (!this.suggestionsList.hasClass('dns-hidden')) {
      this.adjustListHeight();
    }
  };

  private handleInput = (): void => {
    const query = this.inputEl.value.trim();
    this.suggestionsList.empty();
    const filtered = this.suggestionsMatchingQuery(query);
    if (filtered.length > 0) {
      this.showSuggestions(filtered);
    } else {
      this.hideSuggestions();
    }
  };

  private handleFocus = (): void => {
    const query = this.inputEl.value.trim();
    const filtered = this.suggestionsMatchingQuery(query);
    if (filtered.length > 0) {
      this.suggestionsList.empty();
      this.showSuggestions(filtered);
    }
  };

  private handleBlur = (): void => {
    // Delay for handling click on suggestion
    if (this.blurTimeoutId !== null) {
      window.clearTimeout(this.blurTimeoutId);
    }
    this.blurTimeoutId = window.setTimeout(() => {
      this.hideSuggestions();
      this.blurTimeoutId = null;
    }, 100);
  };

  /** Empty query → all folder paths (sorted); otherwise substring match (case-insensitive). */
  private suggestionsMatchingQuery(query: string): string[] {
    const suggestions = this.getSuggestions();
    if (!query) {
      return [...suggestions].sort((a, b) => a.localeCompare(b));
    }
    const lowerQuery = query.toLowerCase();
    return suggestions.filter((s) => s.toLowerCase().includes(lowerQuery));
  }

  private showSuggestions(suggestions: string[]): void {
    // Always clear list before adding new elements
    this.suggestionsList.empty();
    this.suggestionsList.removeClass('dns-hidden');

    // Limit number of displayed suggestions for performance
    const maxSuggestions = 20;
    const limitedSuggestions = suggestions.slice(0, maxSuggestions);

    // Get existing element texts for duplicate checking
    const existingTexts = new Set<string>();

    limitedSuggestions.forEach((suggestion) => {
      // Check if such element already exists
      if (!existingTexts.has(suggestion)) {
        this.createSuggestionItem(suggestion);
        existingTexts.add(suggestion);
      }
    });

    // Show message if there are more suggestions
    if (suggestions.length > maxSuggestions) {
      this.suggestionsList.createDiv({
        cls: 'dns-suggestion-item dns-suggestion-more',
        text: `... and ${suggestions.length - maxSuggestions} more`,
      });
    }

    // Adjust list size to content after adding elements
    // Use requestAnimationFrame for correct calculation after DOM update
    requestAnimationFrame(() => {
      this.adjustListHeight();
    });
  }

  /**
   * Adjusts list height to content considering available screen space
   */
  private adjustListHeight(): void {
    // Check if list is visible
    if (this.suggestionsList.hasClass('dns-hidden')) {
      return;
    }

    // Reset any fixed heights for automatic calculation
    this.suggestionsList.setCssProps({
      '--suggestions-list-height': 'auto',
      '--suggestions-list-overflow': 'auto',
    });
    this.suggestionsList.removeClass('dns-no-scroll');

    // Get actual content height
    const contentHeight = this.suggestionsList.scrollHeight;

    // Calculate available screen space
    const rect = this.suggestionsList.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const spaceBelow = viewportHeight - rect.top;
    const maxAllowedHeight = Math.min(400, Math.max(spaceBelow - 10, 50)); // Minimum 50px, 10px margin from screen edge

    // Set height: either by content or maximum allowed
    if (contentHeight <= maxAllowedHeight && contentHeight > 0) {
      // Content fits, use its actual height
      this.suggestionsList.setCssProps({
        '--suggestions-list-height': `${contentHeight}px`,
        '--suggestions-list-overflow': 'hidden',
      });
      this.suggestionsList.addClass('dns-no-scroll');
    } else if (contentHeight > 0) {
      // Content doesn't fit, set maximum height with scrolling
      this.suggestionsList.setCssProps({
        '--suggestions-list-height': `${maxAllowedHeight}px`,
        '--suggestions-list-overflow': 'auto',
      });
      this.suggestionsList.removeClass('dns-no-scroll');
    }
  }

  private createSuggestionItem(suggestion: string): void {
    // Check if element with such text already exists in list
    const existingItems = Array.from(this.suggestionsList.children);
    const alreadyExists = existingItems.some((child) => {
      return child.textContent.trim() === suggestion;
    });

    if (alreadyExists) {
      return; // Skip if element already exists
    }

    const item = this.suggestionsList.createDiv({
      cls: 'dns-suggestion-item',
      text: suggestion,
    });

    // mousedown + preventDefault: blur on the input would otherwise run before click and
    // Obsidian can revert the field from stale TextComponent state when a suggestion is picked.
    item.addEventListener('mousedown', (evt: MouseEvent) => {
      evt.preventDefault();
      this.inputEl.value = suggestion;
      this.onValueChange(suggestion);
      this.hideSuggestions();
    });
  }

  private hideSuggestions(): void {
    this.suggestionsList.addClass('dns-hidden');
  }
}
