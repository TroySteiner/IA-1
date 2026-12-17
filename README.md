# Form & Field — Profile Quiz Studio

A browser-only starter for creating flexible profile quizzes and showing participants their scores.

## Run it

Open `index.html` in a modern browser, or serve this folder with any static file server. No build step or package installation is required.

## Features

- Edit the quiz title and introduction, add dimensions, and write rating statements.
- Configure each dimension's Likert range, endpoint labels, and scoring method independently.
- Reverse-score statements that are phrased in the opposite direction.
- Preview the participant flow and calculate a separate score for every dimension.
- Save the quiz in browser storage, export/import its JSON, and copy a participant link that carries the quiz definition.

## Current storage boundary

This MVP stores quiz definitions and the most recent result in the current browser only. Participant links include the quiz configuration in the URL; answers are calculated on the participant's device and are not collected centrally. A database-backed service and shared response collection can be added behind the existing `loadQuiz` / `saveQuiz` boundary once a provider is selected.
