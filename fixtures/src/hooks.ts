import type { Reroute } from "@sveltejs/kit";

/** `/id/...` is served by the route of `/...`, as an i18n library's reroute would. */
export const reroute: Reroute = ({ url }) => {
	if (url.pathname === "/id") return "/";
	if (url.pathname.startsWith("/id/")) return url.pathname.slice(3);
};
