// Run the unmodified upstream generator with one key-only, offline VM configuration.
#include "cmdline_params.h"
#include "customization_generator.h"
#include <QCoreApplication>
#include <QFile>
#include <QVariantMap>

static bool save(const QString &name, const QByteArray &content) {
    QFile file(name);
    return file.open(QIODevice::NewOnly | QIODevice::WriteOnly) &&
           file.write(content) == content.size() && file.flush();
}

int main(int argc, char **argv) {
    QCoreApplication app(argc, argv);
    QFile key(QStringLiteral("guest.pub"));
    if (!key.open(QIODevice::ReadOnly)) return 1;
    const auto publicKey = QString::fromLatin1(key.readAll()).trimmed();
    if (!publicKey.startsWith(QStringLiteral("ssh-ed25519 "))) return 2;
    QVariantMap settings;
    settings.insert("hostname", QStringLiteral("olp-boot-check"));
    settings.insert("sshUserName", QStringLiteral("olpci"));
    settings.insert("sshPublicKey", publicKey);
    settings.insert("sshPasswordAuth", false);
    settings.insert("passwordlessSudo", false);
    settings.insert("wifiConfigured", false);

    using rpi_imager::CustomisationGenerator;
    const auto config = CustomisationGenerator::generateCloudInitUserData(
        settings, QString(), true, true);
    const auto network = CustomisationGenerator::generateCloudInitNetworkConfig(settings, true);
    if (config.isEmpty() || !network.isEmpty()) return 3;
    const auto instance = rpi_cmdline::newInstanceId();
    if (!save("user-data", QByteArrayLiteral("#cloud-config\n") + config) ||
        !save("meta-data", rpi_cmdline::nocloudMetaData(instance)) ||
        !save("cmdline", rpi_cmdline::nocloudDatasource(instance))) return 4;
    return 0;
}
