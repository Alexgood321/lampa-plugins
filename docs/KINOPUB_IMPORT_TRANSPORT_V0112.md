# KinoPub 0.1.12-alpha

Authenticated, successful GET responses for bookmarks and item details may omit redundant body status, per https://kinoapi.com/api_video.html. Only normalize documented shapes and exact requested ID for folder/detail; explicit non-success remains rejected. Malformed history rows represented as null so the card-only importer can account for them separately. No writes or playback changes.
