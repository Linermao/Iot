{
  description = "Development environment for the multi-room IoT course project";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs =
    { nixpkgs, ... }:
    {
      devShells = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          python = pkgs.python312.withPackages (ps: [
            ps.fastapi
            ps.pydantic
            ps.uvicorn
            ps.httpx
            ps.paho-mqtt
            ps.confluent-kafka
            ps.pyspark
            ps.numpy
            ps.pytest
          ]);
          sparkVersion = pkgs.python312Packages.pyspark.version;
          initDatabase = pkgs.writeShellApplication {
            name = "lot-db-init";
            runtimeInputs = [ pkgs.coreutils pkgs.sqlite ];
            text = ''
              database=$(realpath --canonicalize-missing -- "''${LOT_DB_PATH:-.lot/lot.sqlite3}")
              mkdir -p -- "$(dirname -- "$database")"
              sqlite3 -batch -bail -cmd '.timeout 5000' "$database" 'PRAGMA journal_mode = WAL;'
            '';
          };
        in
        {
          default = pkgs.mkShell {
            packages = [
              python
              pkgs.sqlite.bin
              initDatabase
              pkgs.jdk17
              pkgs.nodejs_24
              pkgs.docker-client
              pkgs.docker-compose
            ];

            JAVA_HOME = pkgs.jdk17.home;
            SPARK_KAFKA_PACKAGE = "org.apache.spark:spark-sql-kafka-0-10_2.13:${sparkVersion}";

            shellHook = ''
              export LOT_DB_PATH="''${LOT_DB_PATH:-.lot/lot.sqlite3}"
            '';
          };
        }
      );
    };
}
