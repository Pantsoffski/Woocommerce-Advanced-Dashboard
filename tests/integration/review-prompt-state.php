<?php
/** Read or seed review state only in the isolated review-prompt test stores. */
if ( ! defined( 'WP_CLI' ) || ! WP_CLI || ! defined( 'ADWC_INTEGRATION_SANDBOX' ) || ! ADWC_INTEGRATION_SANDBOX ||
	! in_array( get_option( 'siteurl' ), array( 'http://127.0.0.1:38987', 'http://127.0.0.1:38988', 'http://127.0.0.1:38988/shop' ), true ) ) {
	throw new RuntimeException( 'Review prompt sandbox only.' );
}

$user = get_user_by( 'login', $args[0] );
if ( ! $user ) {
	throw new RuntimeException( 'Missing review fixture user.' );
}

global $wpdb;
$key = $wpdb->get_blog_prefix() . 'adwc_review_prompt';
if ( isset( $args[1], $args[2] ) ) {
	update_user_meta( $user->ID, $key, array( 'first_visit' => time() - (int) $args[1], 'visits' => (int) $args[2] ) );
}
echo wp_json_encode( get_user_meta( $user->ID, $key, true ) ) . "\n";
