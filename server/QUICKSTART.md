# Wave server 0.4.0 on Linux

Use a regular Linux account with write access to the installation directory. The server was tested on x86-64 Linux with Python 3.12. It requires Python 3.11 or newer, venv, Bash and access to PyPI on the first run. Review the [upgrade steps](../QUICKSTART.md#upgrade-an-existing-installation) before starting an existing installation.

## Prepare the system

Install missing packages on Debian or Ubuntu if needed.

```bash
sudo apt update
sudo apt install -y python3 python3-venv curl unzip
```

## Start with demo data

Run the following in the directory containing the release ZIP. If it is already extracted, open its server directory and run the last command only.

```bash
unzip Wave-v1.5.0.zip
cd Wave-v1.5.0/server
bash start.sh --demo
```

The script creates .venv, installs requirements.txt and starts the API and background worker. It reinstalls packages when requirements.txt changes. Demo mode queues ten synthetic daily SPY bars and one chain with ten option contracts. It needs no broker credentials. Leave this terminal running.

## Verify the server

Open another terminal on the same machine.

```bash
curl -fsS http://127.0.0.1:8765/health
curl -fsS http://127.0.0.1:8765/v1/jobs
```

Within a few seconds, worker_ready should become true and both jobs should reach done. A fresh demo database should report 20 stored_rows.

- [Interactive API documentation](http://127.0.0.1:8765/docs)
- [SPY option snapshot](http://127.0.0.1:8765/v1/chain?source=demo&symbol=SPY)
- [Daily SPY bars](http://127.0.0.1:8765/v1/bars?source=demo&symbol=SPY&frame=1d&start=2025-03-03&end=2025-03-14)

For a remote Linux server, run `ssh -N -L 8765:127.0.0.1:8765 user@host` on the computer with the browser. Replace the login and host, and keep the tunnel open. Keep the API on loopback. For the browser client, see the [port 8770 instructions](../QUICKSTART.md#launch).

## Stop and restart

Press Ctrl+C. Run `bash start.sh` in this server directory to start without new demo jobs. Market history and schedules persist in `~/.local/share/wave/data` by default. See [the API guide](README.md), [Alpaca setup](../ALPACA.md) and [Schwab setup](../SCHWAB.md).
