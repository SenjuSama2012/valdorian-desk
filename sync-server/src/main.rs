use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use valdorian_sync::config::{DEFAULT_DATA_DIR, ServerConfig};
use valdorian_sync::db::{now_unix, prune_expired, run_online_backup};
use valdorian_sync::{build_router, init_app_state};

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("backup") {
        let mut dest: Option<PathBuf> = None;
        let mut data_dir: Option<PathBuf> = None;
        let mut idx = 2;
        while idx < args.len() {
            match args[idx].as_str() {
                "--data-dir" => {
                    idx += 1;
                    if let Some(val) = args.get(idx) {
                        data_dir = Some(PathBuf::from(val));
                    } else {
                        eprintln!("error: --data-dir requires a path");
                        std::process::exit(2);
                    }
                }
                other if !other.starts_with('-') && dest.is_none() => {
                    dest = Some(PathBuf::from(other));
                }
                _ => {
                    eprintln!("usage: valdorian-sync backup <dest> [--data-dir <dir>]");
                    std::process::exit(2);
                }
            }
            idx += 1;
        }
        let Some(dest_path) = dest else {
            eprintln!("usage: valdorian-sync backup <dest> [--data-dir <dir>]");
            std::process::exit(2);
        };
        let resolved_data = data_dir.unwrap_or_else(|| {
            std::env::var("VALDORIAN_DATA_DIR")
                .map(PathBuf::from)
                .unwrap_or_else(|_| PathBuf::from(DEFAULT_DATA_DIR))
        });
        if let Err(err) = run_online_backup(&resolved_data, &dest_path) {
            eprintln!("backup failed: {err}");
            std::process::exit(1);
        }
        println!("Backup written cleanly.");
        return;
    }

    let config = match ServerConfig::from_env() {
        Ok(c) => c,
        Err(err) => {
            eprintln!("configuration error: {err}");
            std::process::exit(1);
        }
    };
    let bind_addr = config.bind_addr;
    let state = match init_app_state(config).await {
        Ok(s) => s,
        Err(err) => {
            eprintln!("startup error: {err}");
            std::process::exit(1);
        }
    };

    let prune_db = state.db.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(3600));
        ticker.tick().await; // skip immediate boot tick
        loop {
            ticker.tick().await;
            let _ = prune_db
                .exec(|conn| {
                    prune_expired(conn, now_unix());
                    Ok(())
                })
                .await;
        }
    });

    let app = build_router(state, true);
    let listener = match tokio::net::TcpListener::bind(bind_addr).await {
        Ok(l) => l,
        Err(err) => {
            eprintln!("failed to bind {bind_addr}: {err}");
            std::process::exit(1);
        }
    };
    eprintln!("valdorian-sync listening on {bind_addr}");

    let server = axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    });

    if let Err(err) = server.await {
        eprintln!("server error: {err}");
        std::process::exit(1);
    }
}
