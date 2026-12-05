import { buildThumbnailUrl as coreBuildThumbnailUrl } from "@suzuuuuu09/portfolio-core/assets";
import { R2_URL } from "@/consts/base";

export const buildThumbnailUrl = (pathInput: string) => {
	return coreBuildThumbnailUrl(pathInput, { baseUrl: R2_URL });
};
