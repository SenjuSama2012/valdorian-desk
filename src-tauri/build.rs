use std::process::ExitCode;

fn main() -> ExitCode {
    match tauri_build::try_build(tauri_build::Attributes::new()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("the window host did not build: {error:#}");
            ExitCode::FAILURE
        }
    }
}
