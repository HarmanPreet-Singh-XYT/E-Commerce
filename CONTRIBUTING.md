# Contributing to eCommerce Website

First off, thank you for considering contributing to this project! Your contributions are valuable and help improve the project.

## How to Contribute

### Reporting Bugs

If you find a bug, please report it by opening an issue on the GitHub repository. Include the following details:
- A clear and descriptive title.
- Steps to reproduce the issue.
- Expected and actual results.
- Screenshots, if applicable.

### Suggesting Enhancements

If you have ideas for new features or improvements, please submit them as issues. Provide as much detail as possible, including:
- A clear and descriptive title.
- Detailed description of the enhancement.
- Rationale for why the enhancement would be beneficial.
- Any potential challenges or considerations.

### Code Contributions

1. **Fork the Repository:** Click the "Fork" button at the top right of the repository page.

2. **Clone Your Fork:**
   ```sh
   git clone https://github.com/yourusername/E-Commerce.git
   cd E-Commerce
   ```

3. **Create a Branch:**
   ```sh
   git checkout -b feature/your-feature-name
   # or
   git checkout -b bugfix/your-bugfix-name
   ```

4. **Set Up Locally:** Follow [Installation & Local Development](./README.md#installation--local-development) in the README: Node 24, PostgreSQL 16+, `npm install` in both `Server/` and `Client/`, and the environment files based on `Server/.env.example` and `Client/.env.example`.

5. **Make Changes:** Implement your changes in the codebase. If your change needs schema changes, add a numbered SQL file to `Server/migrations/` (the server applies migrations automatically on start, or run `npm run migrate`). Keep the existing code style and conventions.

6. **Run the Checks:**
   ```sh
   # Server: typecheck, build and integration tests against a real Postgres
   cd Server
   npm run typecheck
   npm run build
   npm run test:db   # one-time: starts a throwaway Postgres on port 55432
   npm test          # test setup applies migrations automatically

   # Client: typecheck and production build
   cd ../Client
   npx tsc --noEmit
   npx next build
   ```
   For browser tests, see the Testing section of the README (`DB_PORT=55432 DB_PASS=test ./scripts/e2e.sh` from the repository root).

7. **Commit Changes:**
   ```sh
   git add .
   git commit -m "Description of the changes you made"
   ```

8. **Push to Your Fork:**
   ```sh
   git push origin your-branch-name
   ```

9. **Open a Pull Request:** Go to the original repository and open a pull request. Provide a clear description of your changes and the motivation behind them.

### Code Style

- Please adhere to the existing code style and conventions used in the project. This ensures consistency and readability across the codebase.
- Keep changes focused; add tests and migrations where behaviour or schema changes.

### Running Tests

- If your changes include modifications to the backend or frontend logic, please ensure all tests pass before submitting a pull request. Add tests when fixing a bug or adding a feature. CI runs server typecheck/build/tests, client typecheck/build and the end-to-end Playwright suite.

### Documentation

- If you make changes that affect usage, features, environment variables, API routes, migrations or the database schema, update the documentation accordingly. This includes `README.md`, `ROADMAP.md`, `Server/.env.example` / `Client/.env.example`, the API docs in `Server/routes/apiDocs.ts`, and any other relevant documentation files.

### Thank You!

Thank you for taking the time to contribute to this project. Your efforts are greatly appreciated!

## Contact

For any questions or further discussion, feel free to reach out via email at harmanpreetsingh@programmer.net.
