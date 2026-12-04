import axios from 'axios';

export class FacebookPagePublisher {
  /**
   * Automatically resolves the official Page Access Token from the user access token.
   * This is required by Meta Graph API v22.0 to post directly as the Page without permission errors.
   */
  public static async getPageAccessToken(
    pageId: string,
    userAccessToken: string
  ): Promise<string> {
    try {
      const res = await axios.get(
        `https://graph.facebook.com/v22.0/${pageId}?fields=access_token&access_token=${userAccessToken}`
      );
      if (res.data?.access_token) {
        return res.data.access_token;
      }
    } catch (err: any) {
      console.warn(
        `[Facebook Syndication] Note: could not query Page Access Token for ${pageId}:`,
        err.response?.data?.error?.message || err.message
      );
    }
    return userAccessToken;
  }

  /**
   * Publishes an image photo post to Facebook Page with full caption and hashtags.
   */
  public static async publishPhoto(
    pageId: string,
    userAccessToken: string,
    imageUrl: string,
    caption: string
  ): Promise<string | null> {
    if (!pageId || !userAccessToken) return null;

    try {
      console.log(`[Facebook Syndication] Cross-posting Photo to Facebook Page (${pageId})...`);
      const pageToken = await this.getPageAccessToken(pageId, userAccessToken);

      const res = await axios.post(`https://graph.facebook.com/v22.0/${pageId}/photos`, {
        url: imageUrl,
        caption: caption,
        access_token: pageToken,
      });

      const photoId = res.data?.id;
      console.log(`[Facebook Syndication] ✓ Successfully cross-posted Photo to Facebook Page! ID: ${photoId}`);
      return photoId;
    } catch (err: any) {
      console.warn(
        '[Facebook Syndication] Facebook Photo cross-posting note:',
        err.response?.data?.error?.message || err.message
      );
      return null;
    }
  }

  /**
   * Publishes a video/reel to Facebook Page with full title, description, and hashtags.
   */
  public static async publishVideo(
    pageId: string,
    userAccessToken: string,
    videoUrl: string,
    title: string,
    description: string
  ): Promise<string | null> {
    if (!pageId || !userAccessToken) return null;

    try {
      console.log(`[Facebook Syndication] Cross-posting Video to Facebook Page (${pageId})...`);
      const pageToken = await this.getPageAccessToken(pageId, userAccessToken);

      const res = await axios.post(`https://graph.facebook.com/v22.0/${pageId}/videos`, {
        file_url: videoUrl,
        title: title,
        description: description,
        access_token: pageToken,
      });

      const videoId = res.data?.id;
      console.log(`[Facebook Syndication] ✓ Successfully cross-posted Video to Facebook Page! Video ID: ${videoId}`);
      return videoId;
    } catch (err: any) {
      console.warn(
        '[Facebook Syndication] Facebook Video cross-posting note:',
        err.response?.data?.error?.message || err.message
      );
      return null;
    }
  }
}
