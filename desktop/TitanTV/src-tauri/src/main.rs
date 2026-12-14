// Oculta la consola en Windows en compilaciones release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    titan_tv_lib::run()
}
