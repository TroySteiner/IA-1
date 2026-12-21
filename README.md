# Form & Field — Profile Quiz Studio

A static quiz builder with optional Supabase storage for published quizzes and participant responses.

## Run locally

Open `index.html` in a modern browser, or serve this folder with any static file server. No build step or package installation is required.

## Connect Supabase

1. Create a Supabase project.
2. In the Supabase SQL Editor, run the contents of `supabase-schema.sql`.
3. Copy the project URL and publishable anon key from **Project Settings → API** into `supabase-config.js`:

   ```js
   window.SUPABASE_CONFIG = {
     url: "https://YOUR-PROJECT.supabase.co",
     anonKey: "YOUR-PUBLISHABLE-ANON-KEY"
   };
   ```

4. Configure email authentication in Supabase. If email confirmation is enabled, confirm the owner account before signing in.
5. Deploy the site over HTTPS. Open **Owner dashboard**, create/sign in to an owner account, then publish a quiz.

The Supabase publishable anon key is intended for browser use. **Never put a `service_role` key in this app.** Row-level security in `supabase-schema.sql` lets participants read published quiz definitions and submit responses, while only the authenticated quiz owner can list quizzes or read responses.

## Features

- Edit quiz titles, descriptions, dimensions, rating statements, and per-dimension scales/scoring.
- The bundled 3D-WS questionnaire contains all 39 supplied statements, grouped into Agreement and True of me parts; final Cognitive, Reflective, and Affective scores average all items across both parts.
- The AI-3 template includes all 44 supplied statements, grouped by Awareness, Behavioral, Relational Orientation, and Unbiased Processing; standard and reverse item scoring is retained.
- AI-3 completion and saved-result views provide the attached authenticity overview, detailed definitions for all four dimensions, positive-psychology relevance, use cases, citations, and a note explaining the source's item-count/scale discrepancy.
- AI-3 results and saved participant results include the accompanying overview of all four authenticity dimensions, positive-psychology relevance, use cases, citations, and a note explaining the source's item-count/scale discrepancy.
- `Standard` items use the selected response value directly; `Reverse` items invert the value before averaging the dimension score.
- Results include the full dimension descriptions, the theoretical relationship between them, the reflection section, cited sources, score context, and Ardelt (2003) citation.
- The participant question flow hides dimension/section names and shuffles both section and statement order for each attempt.
- Selecting a response automatically advances to the next statement and completes the quiz after the final response.
- Set participant instructions and custom response labels for each scale point.
- Reverse-score individual statements and preview profile scores.
- Create an owner account, publish/update quizzes, and copy participant links.
- Create the supplied AI-3 as a separate quiz without replacing existing published quizzes.
- Store participant answers and calculated scores in Supabase.
- Review recent submissions and score summaries in the owner dashboard.
- Create a participant account and revisit saved quiz results across sessions and devices.
- Participants can expand each saved result to review the quiz description and dimension interpretation again.
- Ask for a required display name on new accounts and show it beside participant responses in the owner dashboard.
- Keep a local draft and import/export quiz definitions as JSON.

## Data and privacy

Participant links contain a quiz ID, not the quiz definition. Completed responses are stored centrally with answers, scores, and a submission timestamp. When a participant is signed in, `participant_id` associates the response with their account. Authenticated participants can read only their own saved responses; quiz owners can read responses submitted to quizzes they own. The database policy accepts submissions from anyone with a published quiz link; consider rate limiting or adding a CAPTCHA before broad public use.

The browser calculates scores before submitting them. For high-stakes or tamper-resistant scoring, validate answers and calculate scores in a trusted server-side function before storing them.
