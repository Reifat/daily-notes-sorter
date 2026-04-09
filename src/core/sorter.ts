import { TFile, Notice, moment } from 'obsidian';

import type { TFolder, App } from 'obsidian';

type ParsedMoment = {
  isValid(): boolean;
  year(): number;
  date(): number;
  month(): number;
};

type MomentParser = (
  input: string,
  formats: string[],
  locale: string,
  strict: boolean,
) => ParsedMoment;

class Data {
  day: number;
  month: number;
  year: number;
  constructor(day: string, month: string, year: string) {
    this.day = Number(day);
    this.month = Number(month);
    this.year = Number(year);
  }
}

class SortingItem {
  data: Data | undefined;
  path: string;
  basename: string;

  constructor(data: Data | undefined, path: string, basename: string) {
    this.data = data;
    this.path = path;
    this.basename = basename;
  }
}

export class Sorter {
  private app: App | null = null;

  constructor(app?: App) {
    this.app = app || null;
  }
  /**
   * Builds candidate moment formats for textual date parsing
   * (full and abbreviated month names).
   */
  private buildTextualFormats(order: Array<'y' | 'm' | 'd'>, expectedYearDigits: 2 | 4): string[] {
    const yearToken = expectedYearDigits === 2 ? 'YY' : 'YYYY';
    const fullMonthPattern: Record<'y' | 'm' | 'd', string> = {
      y: yearToken,
      m: 'MMMM',
      d: 'D',
    };
    const shortMonthPattern: Record<'y' | 'm' | 'd', string> = {
      y: yearToken,
      m: 'MMM',
      d: 'D',
    };

    return [
      order.map((p) => fullMonthPattern[p]).join(' '),
      order.map((p) => shortMonthPattern[p]).join(' '),
    ];
  }

  /**
   * Normalizes first three date tokens from filename and strips trailing dot from month token
   * so textual month abbreviations like "Jan." or "мар." can be parsed.
   */
  private normalizeTextualDatePrefix(
    fileName: string,
    order: Array<'y' | 'm' | 'd'>,
  ): string | undefined {
    const match = fileName.match(/^(\S+)\s+(\S+)\s+(\S+)/);
    if (!match) {
      return undefined;
    }

    const tokens = [match[1], match[2], match[3]];
    const monthIndex = order.indexOf('m');
    if (monthIndex >= 0) {
      tokens[monthIndex] = tokens[monthIndex].replace(/\.$/, '');
    }

    return tokens.join(' ');
  }

  /**
   * Attempts to parse a textual date at the beginning of the filename using spaces as separators
   * and a specific component order.
   *
   * Example supported variants depending on order:
   * - ['y','m','d'] → "YYYY Month DD" (or "YY Month DD" for 2-digit year)
   * - ['d','m','y'] → "DD Month YYYY"
   * - ['m','d','y'] → "Month DD YYYY"
   *
   * Month can be in English, full or abbreviated (with/without dot).
   * expectedYearDigits: 2 or 4. If 2, year will be expanded (00-49 -> 2000-2049, 50-99 -> 1950-1999).
   */
  private parseTextualDate(
    fileName: string,
    order: Array<'y' | 'm' | 'd'>,
    expectedYearDigits: 2 | 4,
  ): Data | undefined {
    const normalizedPrefix = this.normalizeTextualDatePrefix(fileName, order);
    if (!normalizedPrefix) {
      return undefined;
    }

    const formats = this.buildTextualFormats(order, expectedYearDigits);
    const locales = ['en'];

    const parseMoment = moment as unknown as MomentParser;

    for (const locale of locales) {
      const parsed = parseMoment(normalizedPrefix, formats, locale, true);
      if (!parsed.isValid()) {
        continue;
      }

      // Keep original YY pivot behavior for backwards compatibility:
      // 00-49 -> 2000-2049, 50-99 -> 1950-1999
      let yearNum = parsed.year();
      if (expectedYearDigits === 2) {
        const tokens = normalizedPrefix.split(/\s+/);
        const yearIndex = order.indexOf('y');
        const yearToken = yearIndex >= 0 ? tokens[yearIndex] : undefined;
        if (yearToken && /^\d{2}$/.test(yearToken)) {
          const yy = Number(yearToken);
          yearNum = yy < 50 ? 2000 + yy : 1900 + yy;
        }
      }

      return new Data(String(parsed.date()), String(parsed.month() + 1), String(yearNum));
    }

    return undefined;
  }
  /**
   * Extracts date from file name according to specified format
   * Supported formats: YYYY-MM-DD, DD.MM.YYYY, DD.MM.YY, MM/DD/YYYY
   * Parses date from the beginning of file name
   */
  private extractDate(fileName: string, dateFormat: string): Data | undefined {
    let day: string, month: string, year: string;
    let match: RegExpMatchArray | null = null;

    switch (dateFormat) {
      case 'YYYY-MM-DD': {
        // Format: 2024-01-15 (search at the beginning of string)
        // Require exactly one non-alphanumeric separator and it must be the same between components
        match = fileName.match(/^(\d{4})([^A-Za-z0-9])(\d{1,2})\2(\d{1,2})/);
        if (match) {
          year = match[1];
          month = match[3];
          day = match[4];
        } else {
          // Try textual date fallback with the same order and spaces: "YYYY Month DD"
          return this.parseTextualDate(fileName, ['y', 'm', 'd'], 4);
        }
        break;
      }
      case 'DD.MM.YYYY': {
        // Format: 15.01.2024 (search at the beginning of string)
        // Require exactly one non-alphanumeric separator and it must be the same between components
        match = fileName.match(/^(\d{1,2})([^A-Za-z0-9])(\d{1,2})\2(\d{4})/);
        if (match) {
          day = match[1];
          month = match[3];
          year = match[4];
        } else {
          // Try textual date fallback with the same order and spaces: "DD Month YYYY"
          return this.parseTextualDate(fileName, ['d', 'm', 'y'], 4);
        }
        break;
      }
      case 'DD.MM.YY': {
        // Format: 15.01.24 (search at the beginning of string)
        // Require exactly one non-alphanumeric separator and it must be the same between components
        match = fileName.match(/^(\d{1,2})([^A-Za-z0-9])(\d{1,2})\2(\d{2})/);
        if (match) {
          day = match[1];
          month = match[3];
          const yy = parseInt(match[4], 10);
          // Convert two-digit year to four-digit
          // YY < 50 -> 20YY, otherwise 19YY
          year = yy < 50 ? `20${match[4]}` : `19${match[4]}`;
        } else {
          // Try textual date fallback with the same order and spaces: "DD Month YY"
          return this.parseTextualDate(fileName, ['d', 'm', 'y'], 2);
        }
        break;
      }
      case 'MM/DD/YYYY': {
        // Format: 01/15/2024 (search at the beginning of string)
        // Require exactly one non-alphanumeric separator and it must be the same between components
        match = fileName.match(/^(\d{1,2})([^A-Za-z0-9])(\d{1,2})\2(\d{4})/);
        if (match) {
          month = match[1];
          day = match[3];
          year = match[4];
        } else {
          // Try textual date fallback with the same order and spaces: "Month DD YYYY"
          return this.parseTextualDate(fileName, ['m', 'd', 'y'], 4);
        }
        break;
      }
      default:
        console.warn(`[Sorter] Unsupported date format: ${dateFormat}`);
        return undefined;
    }

    return new Data(day, month, year);
  }

  /**
   * Sorts files in folder by date (year, month, day)
   * Files not matching the format are placed at the top (descending) or bottom (ascending)
   * @param sortedFolder - folder to sort
   * @param fileItems - collection of all file explorer items
   * @param ascending - sort direction: true for ascending, false for descending
   * @param dateFormat - date format for parsing (YYYY-MM-DD, DD.MM.YYYY, MM/DD/YYYY)
   * @returns sorted array of items
   */
  sortFolder(
    sortedFolder: TFolder,
    fileItems: Record<string, unknown>,
    ascending: boolean = true,
    dateFormat: string = 'YYYY-MM-DD',
  ): unknown[] {
    const allFileItemsCollection = fileItems;

    // Separate files into matching and non-matching format
    const filesWithDate: Array<SortingItem> = [];
    const filesWithoutDate: Array<SortingItem> = [];

    sortedFolder.children
      .filter((entry): entry is TFile => {
        return entry instanceof TFile;
      })
      .forEach((item: TFile) => {
        const dateData = this.extractDate(item.basename, dateFormat);
        const sortingItem = new SortingItem(dateData, item.path, item.basename);

        if (dateData) {
          filesWithDate.push(sortingItem);
        } else {
          filesWithoutDate.push(sortingItem);
        }
      });

    // Show notification if there are files not matching the format
    if (filesWithoutDate.length > 0 && this.app) {
      const fileNames = filesWithoutDate
        .slice(0, 3)
        .map((item) => item.basename)
        .join(', ');
      const moreFiles =
        filesWithoutDate.length > 3 ? ` and ${filesWithoutDate.length - 3} more` : '';
      const message = `Found ${filesWithoutDate.length} file(s) in folder "${sortedFolder.path}" that do not match format ${dateFormat}: ${fileNames}${moreFiles}`;

      new Notice(message, 5000);
    }

    // Sort files with date
    if (filesWithDate.length > 0) {
      filesWithDate.sort((a: SortingItem, b: SortingItem) => {
        if (!a.data || !b.data) {
          return !a.data ? 1 : -1;
        }

        const diffYear = a.data.year - b.data.year;
        if (diffYear === 0) {
          const diffMonth = a.data.month - b.data.month;
          if (diffMonth === 0) {
            const diff = a.data.day - b.data.day;
            return ascending ? diff : -diff;
          }
          return ascending ? diffMonth : -diffMonth;
        }
        return ascending ? diffYear : -diffYear;
      });
    }

    // Sort files without date by name (for consistency)
    filesWithoutDate.sort((a: SortingItem, b: SortingItem) => {
      return a.basename.localeCompare(b.basename);
    });

    // Combine results: files without date at top (descending) or bottom (ascending)
    let resultItems: Array<SortingItem>;
    if (ascending) {
      // Ascending: files with date first, then without date
      resultItems = [...filesWithDate, ...filesWithoutDate];
    } else {
      // Descending: files without date first, then with date
      resultItems = [...filesWithoutDate, ...filesWithDate];
    }

    // Convert to FileExplorer items
    const result = resultItems
      .map((item: SortingItem) => allFileItemsCollection[item.path])
      .filter((item) => item !== undefined);

    return result;
  }
}
