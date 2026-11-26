using System.Collections.Generic;

namespace Michiamp
{
    /// <summary>Native texts (tray menu). The web interface keeps its own in web/i18n.js and web/lang/.</summary>
    internal static class Strings
    {
        // show, hide, quit, nothing, trayHint, signIn
        private static readonly Dictionary<string, string[]> T = new Dictionary<string, string[]>
        {
            { "en", new[] { "Show", "Hide", "Quit", "Nothing playing", "Michiamp keeps playing here. You can change this in Settings.", "Sign in with Google" } },
            { "es", new[] { "Mostrar", "Ocultar", "Salir", "Nada en reproducción", "Michiamp sigue sonando aquí. Puedes cambiar esto en Configuración.", "Iniciar sesión con Google" } },
            { "pt", new[] { "Mostrar", "Ocultar", "Sair", "Nada tocando", "O Michiamp continua tocando aqui. Você pode mudar isso nas Configurações.", "Fazer login com o Google" } },
            { "fr", new[] { "Afficher", "Masquer", "Quitter", "Aucune lecture", "Michiamp continue de jouer ici. Modifiable dans les Paramètres.", "Se connecter avec Google" } },
            { "de", new[] { "Anzeigen", "Ausblenden", "Beenden", "Keine Wiedergabe", "Michiamp spielt hier weiter. Das kannst du in den Einstellungen ändern.", "Mit Google anmelden" } },
            { "it", new[] { "Mostra", "Nascondi", "Esci", "Nessuna riproduzione", "Michiamp continua a suonare qui. Puoi cambiarlo nelle Impostazioni.", "Accedi con Google" } },
            { "ru", new[] { "Показать", "Скрыть", "Выход", "Ничего не играет", "Michiamp продолжает играть здесь. Это можно изменить в настройках.", "Войти через Google" } },
            { "ja", new[] { "表示", "隠す", "終了", "再生していません", "Michiamp はここで再生を続けます。設定で変更できます。", "Google でログイン" } },
            { "zh", new[] { "显示", "隐藏", "退出", "未在播放", "Michiamp 会在这里继续播放。可在设置中更改。", "使用 Google 登录" } },
            { "ko", new[] { "보이기", "숨기기", "종료", "재생 중인 곡 없음", "Michiamp가 여기서 계속 재생됩니다. 설정에서 바꿀 수 있습니다.", "Google로 로그인" } },
        };
        private static readonly string[] Keys = { "show", "hide", "quit", "nothing", "trayHint", "signIn" };

        public static string Get(string lang, string key)
        {
            string[] arr;
            if (!T.TryGetValue(lang ?? "en", out arr)) arr = T["en"];
            int i = System.Array.IndexOf(Keys, key);
            return i >= 0 ? arr[i] : key;
        }
    }
}
