# Routes That Can Alter `touchpoints#show`

This document lists routes that can mutate a form in ways that change what `GET /touchpoints/:id` returns.

`touchpoints#show` redirects HTML requests to the submission route and delegates JS rendering to `@form.touchpoints_js_string`.
That JS payload is built from form-level fields plus `ordered_questions`, which are assembled from `form_sections` and their ordered `questions`.

Relevant code:

- `app/controllers/touchpoints_controller.rb:7-18`
- `app/controllers/touchpoints_controller.rb:21-35`
- `app/models/form.rb:306-372`
- `app/models/form.rb:953-959`

## Routes That Directly Change `touchpoints#show` Output

| Route | Controller#action | Mutates | Why it can change `touchpoints#show` output |
|---|---|---|---|
| `PATCH /admin/forms/:id` | `admin/forms#update` | General form fields from `form_params` | `Form#touchpoints_js_string` includes form-level fields like `modal_button_text`, `element_selector`, `delivery_method`, `load_css`, `kind`, `title`, `instructions`, `disclaimer_text`, and logo config (`app/models/form.rb:315-349`) |
| `PATCH /admin/forms/:id/update_title` | `admin/forms#update_title` | `title` | `title` is included in widget JS payload (`app/controllers/admin/forms_controller.rb:108-112`, `app/models/form.rb:330`) |
| `PATCH /admin/forms/:id/update_instructions` | `admin/forms#update_instructions` | `instructions` | `instructions` is included in widget JS payload (`app/controllers/admin/forms_controller.rb:114-118`, `app/models/form.rb:331`) |
| `PATCH /admin/forms/:id/update_disclaimer_text` | `admin/forms#update_disclaimer_text` | `disclaimer_text` | `disclaimer_text` is included in widget JS payload (`app/controllers/admin/forms_controller.rb:120-124`, `app/models/form.rb:332`) |
| `PATCH /admin/forms/:id/update_success_text` | `admin/forms#update_success_text` | `success_text_heading`, `success_text` | Both are included in widget JS payload (`app/controllers/admin/forms_controller.rb:126-130`, `app/models/form.rb:322-323`) |
| `PATCH /admin/forms/:id/update_display_logo` | `admin/forms#update_display_logo` | `logo`, `header_logo_display`, `logo_alt_text` via `form_logo_params` | Widget JS includes `logo_url`, `logo_class`, `logo_alt_text` (`app/controllers/admin/forms_controller.rb:132-140`, `app/models/form.rb:333-349`) |
| `DELETE /admin/forms/:id/remove_logo` | `admin/forms#remove_logo` | removes `logo` | Removes logo-derived fields from widget output (`app/controllers/admin/forms_controller.rb:142-150`, `app/models/form.rb:333-349`) |
| `PATCH /admin/forms/:id/update_admin_options` | `admin/forms#update_admin_options` | admin option fields via `form_admin_options_params` | Can affect widget payload when those options include fields like `enable_turnstile` or `verify_csrf` (`app/controllers/admin/forms_controller.rb:160-164`, `app/models/form.rb:327-329`) |
| `PATCH /admin/forms/:id/update_form_manager_options` | `admin/forms#update_form_manager_options` | same option fields via `form_admin_options_params` | Same reason as above (`app/controllers/admin/forms_controller.rb:166-171`, `app/models/form.rb:327-329`) |
| `POST /admin/forms/:form_id/questions` | `admin/questions#create` | creates a `Question` | `touchpoints_js_string` includes `ordered_questions.map` (`app/controllers/admin/questions_controller.rb:29-41`, `app/models/form.rb:350-357`, `953-959`) |
| `PATCH /admin/forms/:form_id/questions/:id` | `admin/questions#update` | `question_type`, `text`, `placeholder_text`, `help_text`, `answer_field`, `position`, `is_required`, `character_limit`, `form_section_id` | Widget payload includes question fields and ordering comes from sections/questions (`app/controllers/admin/questions_controller.rb:44-52`, `87-99`, `app/models/form.rb:350-357`, `953-959`) |
| `DELETE /admin/forms/:form_id/questions/:id` | `admin/questions#destroy` | destroys a `Question` | Removes a rendered question from widget output (`app/controllers/admin/questions_controller.rb:55-63`, `app/models/form.rb:350-357`) |
| `PATCH /admin/forms/:form_id/questions/sort` | `admin/questions#sort` | `position`, `form_section_id` on questions | Changes question order and section membership, which changes `ordered_questions` (`app/controllers/admin/questions_controller.rb:20-27`, `app/models/form.rb:953-959`) |
| `POST /admin/forms/:form_id/questions/:question_id/question_options` | `admin/question_options#create` | creates `QuestionOption` records | Changes selectable choices for a question; affects widget rendering for radio/checkbox/dropdown-type questions (`app/controllers/admin/question_options_controller.rb:41-86`) |
| `POST /admin/forms/:form_id/questions/:question_id/question_options/create_other` | `admin/question_options#create_other` | creates "Other" option | Changes rendered selectable choices (`app/controllers/admin/question_options_controller.rb:88-104`) |
| `PATCH /admin/forms/:form_id/questions/:question_id/question_options/:id` | `admin/question_options#update` | `text`, `value`, `position` | Changes selectable choice labels/values/order (`app/controllers/admin/question_options_controller.rb:106-109`, `126-132`) |
| `PATCH /admin/forms/:form_id/questions/:question_id/question_options/:question_option_id/update_title` | `admin/question_options#update_title` | option `text` | Changes displayed option label (`app/controllers/admin/question_options_controller.rb:35-39`) |
| `DELETE /admin/forms/:form_id/questions/:question_id/question_options/:id` | `admin/question_options#destroy` | destroys `QuestionOption` | Removes a selectable choice (`app/controllers/admin/question_options_controller.rb:111-113`) |
| `PATCH /admin/forms/:form_id/questions/:question_id/question_options/sort` | `admin/question_options#sort` | option `position` | Reorders selectable choices (`app/controllers/admin/question_options_controller.rb:23-33`) |
| `POST /admin/forms/:form_id/form_sections` | `admin/form_sections#create` | creates `FormSection` | `ordered_questions` is built by iterating `form_sections` in order (`app/controllers/admin/form_sections_controller.rb:36-45`, `app/models/form.rb:953-959`) |
| `PATCH /admin/forms/:form_id/form_sections/:id` | `admin/form_sections#update` | section fields like `position`, `next_section_id`, `title` | Section ordering participates in `ordered_questions`; title may affect display if section titles are rendered (`app/controllers/admin/form_sections_controller.rb:47-53`, `75-76`, `app/models/form.rb:953-959`) |
| `PATCH /admin/forms/:form_id/form_sections/:form_section_id/update_title` | `admin/form_sections#update_title` | section `title` | Can affect rendered output if section titles are shown (`app/controllers/admin/form_sections_controller.rb:30-34`) |
| `DELETE /admin/forms/:form_id/form_sections/:id` | `admin/form_sections#destroy` | destroys `FormSection` | Changes question grouping/order, and possibly removes a displayed section wrapper (`app/controllers/admin/form_sections_controller.rb:55-63`, `app/models/form.rb:953-959`) |
| `PATCH /admin/forms/:form_id/form_sections/:form_section_id/sort` | `admin/form_sections#sort` | section `position` | Reorders sections, which reorders `ordered_questions` (`app/controllers/admin/form_sections_controller.rb:22-28`, `app/models/form.rb:953-959`) |

## State-Changing Routes That May Matter Indirectly

| Route | Controller#action | Mutates | Note |
|---|---|---|---|
| `POST /admin/forms/:id/publish` | `admin/forms#publish` | `aasm_state` to `published` | I did not find a published-state check in `touchpoints#show` or `Form#touchpoints_js_string`, so this changes form state but not clearly the widget payload itself |
| `POST /admin/forms/:id/archive` | `admin/forms#archive` | `aasm_state` to `archived` | Same caveat |
| `POST /admin/forms/:id/reset` | `admin/forms#reset` | `aasm_state` to `created` | Same caveat |
| `POST /admin/forms/:id/submit` | `admin/forms#submit` | `aasm_state` to `submitted` | Same caveat |
| `POST /admin/forms/:id/approve` | `admin/forms#approve` | `aasm_state` to `approved` | Same caveat |
