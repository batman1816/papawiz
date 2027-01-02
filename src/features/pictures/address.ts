/**
 * The pictures of questions and of their mark schemes: small PDFs, 35,000 of them. A picture's address is the path it
 * was first stored under, on our own domain. Where its bytes are today is found by read.ts, so they can move without
 * any page, saved paper or database row changing.
 */
export const PICTURE_PATH = /^qa\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.pdf|\/ms\.pdf)$/;

export const pictureHref = (path: string): string => `/pic/${path.split("/").map(encodeURIComponent).join("/")}`;
