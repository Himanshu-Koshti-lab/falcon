-- card-swipe-approved carries EDS's swipeId. EDS may publish a swipe twice (a crash between Kafka's acknowledgement
-- and marking it published), at another offset: store it once.
CREATE UNIQUE INDEX events_swipe_id ON events (event, (data->>'swipeId')) WHERE data ? 'swipeId';
