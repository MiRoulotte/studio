export const toDateInputValue = (iso: string | null | undefined): string => {
    if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
        return iso.slice(0, 10);
    }

    return new Date().toISOString().slice(0, 10);
};

export const fromDateInputValue = (value: string): string => `${value}T00:00:00.000Z`;

export const parseKeywords = (raw: string): string[] | null => {
    const items = raw
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);

    return items.length > 0 ? items : null;
};

export const formatKeywords = (keywords: string[] | null | undefined): string =>
    keywords && keywords.length > 0 ? keywords.join(", ") : "";
