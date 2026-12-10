use rusqlite::OptionalExtension;

use super::Store;

/// Persisted First-Run Onboarding completion state.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct OnboardingStateRow {
    pub completed: bool,
    pub completed_at: Option<String>,
}

impl Store {
    pub fn get_onboarding_state(&self) -> Result<OnboardingStateRow, String> {
        let row = self
            .conn
            .query_row(
                "SELECT completed, completed_at FROM onboarding_state WHERE id = 1",
                [],
                |row| {
                    Ok(OnboardingStateRow {
                        completed: row.get::<_, i64>(0)? != 0,
                        completed_at: row.get(1)?,
                    })
                },
            )
            .optional()
            .map_err(|_| "Failed to read onboarding state".to_string())?;
        Ok(row.unwrap_or(OnboardingStateRow {
            completed: false,
            completed_at: None,
        }))
    }

    pub fn set_onboarding_completed(&self, completed: bool) -> Result<OnboardingStateRow, String> {
        if completed {
            self.conn
                .execute(
                    "INSERT INTO onboarding_state (id, completed, completed_at)
                     VALUES (1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
                     ON CONFLICT(id) DO UPDATE SET
                        completed = 1,
                        completed_at = excluded.completed_at",
                    [],
                )
                .map_err(|_| "Failed to update onboarding state".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO onboarding_state (id, completed, completed_at)
                     VALUES (1, 0, NULL)
                     ON CONFLICT(id) DO UPDATE SET
                        completed = 0,
                        completed_at = NULL",
                    [],
                )
                .map_err(|_| "Failed to reset onboarding state".to_string())?;
        }
        self.get_onboarding_state()
    }
}
