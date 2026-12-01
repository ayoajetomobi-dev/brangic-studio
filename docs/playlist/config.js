/* Keys for everyone who opens brangic.studio/playlist. Leave them empty and each visitor adds their own in Settings.
   Both are meant to sit in a web page, but only when restricted to this site:
   - youtubeApiKey: a YouTube Data API v3 key, restricted in Google Cloud to the website https://brangic.studio/*
   - appleDeveloperToken: from tools/playlist/make-apple-token.mjs, which limits it to https://brangic.studio */
window.PLAYLIST_CONFIG = {
  youtubeApiKey: '',
  appleDeveloperToken: '',
};
