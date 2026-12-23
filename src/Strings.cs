using System.Collections.Generic;

namespace Michiamp
{
    /// <summary>Native texts (tray menu, taskbar buttons). The web interface keeps its own in web/i18n.js and web/lang/.</summary>
    internal static class Strings
    {
        // show, hide, quit, nothing, trayHint, signIn, playPause, stop, prev, next, updateReady, updateTo
        private static readonly Dictionary<string, string[]> T = new Dictionary<string, string[]>
        {
            { "en", new[] { "Show", "Hide", "Quit", "Nothing playing", "Michiamp keeps playing here. You can change this in Settings.", "Sign in with Google", "Play / pause", "Stop", "Previous", "Next", "Michiamp {0} is ready. Click to see it.", "Update to {0}" } },
            { "es", new[] { "Mostrar", "Ocultar", "Salir", "Nada en reproducción", "Michiamp sigue sonando aquí. Puedes cambiar esto en Configuración.", "Iniciar sesión con Google", "Reproducir / pausar", "Detener", "Anterior", "Siguiente", "Michiamp {0} está lista. Haz clic para verla.", "Actualizar a {0}" } },
            { "pt", new[] { "Mostrar", "Ocultar", "Sair", "Nada tocando", "O Michiamp continua tocando aqui. Você pode mudar isso nas Configurações.", "Fazer login com o Google", "Reproduzir / pausar", "Parar", "Anterior", "Próxima", "O Michiamp {0} está pronto. Clique para ver.", "Atualizar para {0}" } },
            { "fr", new[] { "Afficher", "Masquer", "Quitter", "Aucune lecture", "Michiamp continue de jouer ici. Modifiable dans les Paramètres.", "Se connecter avec Google", "Lecture / pause", "Arrêter", "Précédent", "Suivant", "Michiamp {0} est disponible. Cliquez pour voir.", "Mettre à jour vers {0}" } },
            { "de", new[] { "Anzeigen", "Ausblenden", "Beenden", "Keine Wiedergabe", "Michiamp spielt hier weiter. Das kannst du in den Einstellungen ändern.", "Mit Google anmelden", "Wiedergabe / Pause", "Stopp", "Zurück", "Weiter", "Michiamp {0} ist da. Klicke, um es zu sehen.", "Auf {0} aktualisieren" } },
            { "it", new[] { "Mostra", "Nascondi", "Esci", "Nessuna riproduzione", "Michiamp continua a suonare qui. Puoi cambiarlo nelle Impostazioni.", "Accedi con Google", "Riproduci / pausa", "Ferma", "Precedente", "Successivo", "Michiamp {0} è pronta. Fai clic per vederla.", "Aggiorna a {0}" } },
            { "ru", new[] { "Показать", "Скрыть", "Выход", "Ничего не играет", "Michiamp продолжает играть здесь. Это можно изменить в настройках.", "Войти через Google", "Воспроизвести / пауза", "Стоп", "Назад", "Далее", "Доступна версия Michiamp {0}. Нажмите, чтобы посмотреть.", "Обновить до {0}" } },
            { "ja", new[] { "表示", "隠す", "終了", "再生していません", "Michiamp はここで再生を続けます。設定で変更できます。", "Google でログイン", "再生 / 一時停止", "停止", "前へ", "次へ", "Michiamp {0} が利用できます。クリックして確認してください。", "{0} に更新" } },
            { "zh", new[] { "显示", "隐藏", "退出", "未在播放", "Michiamp 会在这里继续播放。可在设置中更改。", "使用 Google 登录", "播放 / 暂停", "停止", "上一首", "下一首", "Michiamp {0} 已可更新。点击查看。", "更新到 {0}" } },
            { "ko", new[] { "보이기", "숨기기", "종료", "재생 중인 곡 없음", "Michiamp가 여기서 계속 재생됩니다. 설정에서 바꿀 수 있습니다.", "Google로 로그인", "재생 / 일시정지", "정지", "이전", "다음", "Michiamp {0} 버전이 나왔습니다. 클릭해서 확인하세요.", "{0}(으)로 업데이트" } },
        };
        private static readonly string[] Keys = { "show", "hide", "quit", "nothing", "trayHint", "signIn", "playPause", "stop", "prev", "next", "updateReady", "updateTo" };

        public static string Get(string lang, string key)
        {
            string[] arr;
            if (!T.TryGetValue(lang ?? "en", out arr)) arr = T["en"];
            int i = System.Array.IndexOf(Keys, key);
            return i >= 0 ? arr[i] : key;
        }
    }
}
