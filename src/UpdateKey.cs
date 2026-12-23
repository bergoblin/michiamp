namespace Michiamp
{
    /// <summary>Public keys that check the updates: either of them is enough. "tools\update-keys.cmd" writes them; the private
    /// ones never go in the project. Without the first one, this build has no updater (for example, in a fork).</summary>
    internal static class UpdateKey
    {
        public const string Public = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEKE/l3R4qMkl7zuWt+VvxAFnMXZs6LeNzcNEIe34NlKbuxERgASYOxNCZGdP3YfX9Ujes1Egk2JVenTXq0GmHPQ==";
        public const string Reserve = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEuz1TztuaOFnGhVFFQmljaX9vXmLNj2ZlMqYgO6/2nEK0aGtkIT1/u5gdgIeksLE5lCjbyl97QkdLnmTOsPcTfQ==";    // kept on a USB drive, in case the other one is lost
    }
}
