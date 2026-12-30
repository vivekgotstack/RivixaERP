# Package the media processor from its own folder so it can deploy independently.
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml .
COPY src/main ./src/main
RUN --mount=type=cache,target=/root/.m2/repository mvn -B -ntp -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /build/target/*.jar app.jar
# Run image processing as an unprivileged user. Render provides the listening port.
USER 10001:10001
ENV SERVER_ADDRESS=0.0.0.0
EXPOSE 10000
CMD ["sh", "-c", "exec java -XX:MaxRAMPercentage=50.0 -jar app.jar --server.port=\"${PORT:-10000}\""]
