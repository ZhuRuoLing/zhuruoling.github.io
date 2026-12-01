export const socialCardWidth = 1200;
export const socialCardHeight = 630;

export function socialCardPath(pathname: string) {
    const page = pathname.replace(/^\/+|\/+$/g, '');
    return `/og/${page ? `${page}/` : ''}index.png`;
}
