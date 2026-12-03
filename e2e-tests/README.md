# End-to-end (system) tests

Browser-based tests that open the real app in Chrome with Playwright.

## Run them

From the project root (the folder with `frontend` and `backend`):

    npm ci                      # once, installs the app
    cd e2e-tests
    npm install                 # once, installs Playwright
    npx playwright install chromium   # once, downloads the test browser
    npm test                    # starts the app and runs the tests

Watch the browser click through the app (slowed down):

    SLOWMO=500 npx playwright test --headed        # Mac/Linux
    $env:SLOWMO=500; npx playwright test --headed  # Windows PowerShell

Open the HTML report afterwards:

    npm run report

## What is tested
1. Portal home page offers participant and organizer/admin access
2. A blank login form is not submitted
3. A signed-out visitor cannot open organizer or admin pages
4. An event link opens the join form and rejects a badly formed email

The tests need no backend or database. Login as a real organizer is not
covered here because it needs a Supabase project.
