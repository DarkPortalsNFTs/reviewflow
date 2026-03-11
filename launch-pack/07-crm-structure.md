# CRM Spreadsheet Structure

## Sheet 1: Leads

Columns:
- lead_id
- business_name
- niche
- city
- website
- google_maps_url
- facebook_page
- linkedin_profile
- owner_name
- job_title
- email
- phone
- google_rating
- review_count
- has_website
- source
- lead_quality
- status
- last_contact_date
- next_follow_up_date
- contact_attempts
- preferred_channel
- notes
- objection
- booked_demo
- trial_started
- won_lost
- monthly_value

Recommended dropdowns:
- niche: barber, dentist, garage, plumber, electrician, restaurant, estate agent, cleaner, retail
- source: Google Maps, LinkedIn, Facebook, directory, referral
- lead_quality: A, B, C
- status: new, researched, contacted, replied, demo booked, demo completed, trial started, active, won, lost
- preferred_channel: email, phone, LinkedIn, Facebook
- won_lost: won, lost, open

## Sheet 2: Activity Log

Columns:
- date
- lead_id
- business_name
- activity_type
- channel
- message_summary
- outcome
- next_step
- next_step_date

## Sheet 3: Demo Pipeline

Columns:
- lead_id
- business_name
- owner_name
- demo_date
- demo_time
- attended
- interest_level
- main_pain_point
- main_objection
- trial_offer_sent
- trial_status
- close_probability
- next_action

## Sheet 4: Customers

Columns:
- customer_id
- business_name
- plan
- start_date
- trial_end_date
- conversion_date
- monthly_revenue
- setup_complete
- first_requests_sent
- active_usage
- testimonial_status
- referral_potential
- notes

## Lead Scoring Model

- +3 if rating is between 4.0 and 4.6
- +3 if review count is between 20 and 200
- +2 if the business has a professional website
- +2 if niche is high value like dentist, estate agent, or garage
- +2 if owner or contact details are available
- +1 if active on Facebook or LinkedIn

Interpretation:
- 10-13: high priority
- 7-9: medium priority
- 4-6: low priority
