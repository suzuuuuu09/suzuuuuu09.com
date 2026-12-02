import { toWikiLinkNodes as coreToWikiLinkNodes } from "@suzuuuuu09/portfolio-core/markdown";
import { R2_URL } from "../../../consts/base";

export function toWikiLinkNodes(value: string) {
	return coreToWikiLinkNodes(value, { baseUrl: R2_URL });
}
