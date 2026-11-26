<?php
/**
 * One-time review prompt for the site dashboard widget.
 *
 * @package AdvancedDashboardForWooCommerce
 */

defined( 'ABSPATH' ) || exit;

/** Stores review eligibility for the current user on the current site. */
final class ADWC_Review_Prompt {
	/** Site-prefixed user meta key suffix. */
	private const META_KEY = 'adwc_review_prompt';

	/** Number of dashboard visits required for the prompt. */
	private const MIN_VISITS = 3;

	/**
	 * Tie the dismissal form's nonce to this site's dashboard.
	 *
	 * @return string
	 */
	public static function nonce_action() {
		return 'adwc_dismiss_review_' . get_current_blog_id();
	}

	/**
	 * Record an authorized widget render and claim the prompt before producing markup.
	 *
	 * @return bool Whether this request should display the prompt.
	 */
	public static function record_visit() {
		$screen = get_current_screen();
		$method = sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ?? '' ) );
		if ( 'GET' !== $method || ! is_blog_admin() || ! $screen || 'dashboard' !== $screen->id ) {
			return false;
		}
		if ( in_array( ADWC_Plugin::WIDGET_ID, get_hidden_meta_boxes( $screen ), true ) ||
			in_array( ADWC_Plugin::WIDGET_ID, (array) get_user_option( 'closedpostboxes_dashboard' ), true ) ) {
			return false;
		}

		global $wpdb;
		$user_id = get_current_user_id();
		$key     = $wpdb->get_blog_prefix() . self::META_KEY;
		$now     = time();
		$first   = array(
			'first_visit' => $now,
			'visits'      => 1,
		);

		for ( $attempt = 0; $attempt < self::MIN_VISITS; ++$attempt ) {
			$state = get_user_meta( $user_id, $key, true );
			if ( '' === $state ) {
				if ( add_user_meta( $user_id, $key, $first, true ) ) {
					return false;
				}
			} elseif ( is_array( $state ) && isset( $state['first_visit'], $state['visits'] ) &&
				is_int( $state['first_visit'] ) && $state['first_visit'] > 0 &&
				is_int( $state['visits'] ) && $state['visits'] > 0 ) {
				$visits = min( self::MIN_VISITS, $state['visits'] + 1 );
				$show   = self::MIN_VISITS === $visits && $now >= $state['first_visit'] + 7 * DAY_IN_SECONDS;
				$next   = $show ? 'shown' : array(
					'first_visit' => $state['first_visit'],
					'visits'      => $visits,
				);
				if ( $state === $next ) {
					return false;
				}
				// Only the request that replaces the previous value can show the prompt.
				if ( update_user_meta( $user_id, $key, $next, $state ) ) {
					return $show;
				}
			} else {
				return false;
			}

			// A concurrent request may have changed the value in the database.
			wp_cache_delete( $user_id, 'user_meta' );
		}
		return false;
	}
}
